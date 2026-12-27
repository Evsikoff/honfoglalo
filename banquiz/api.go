package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// rpcCaller — то, что умеет вызывать функции базы (в тестах подменяется).
type rpcCaller interface {
	rpc(ctx context.Context, fn string, args any) (json.RawMessage, error)
}

// configReader читает значение из таблицы config (banquiz.config).
type configReader interface {
	configValue(ctx context.Context, key string) (string, error)
}

type app struct {
	db      rpcCaller
	config  configReader
	static  http.Handler
	courses fs.FS
	ai      answerGenerator
	team    *teamHub // командная игра «iTeam Lead» (team_*.go)
	voice   *voiceService
}

// API:
//
//	POST   /api/login                  {device_id, link_game_id?} → {user_id, user_privileges, balance}
//	GET    /api/editor                              → {difficulties, topics, subtopics, questions, limits}
//	GET    /api/editor/game-plan                    → сколько вопросов каждого типа в партии
//	POST   /api/editor/topics          тема          → сохранённая тема
//	DELETE /api/editor/topics/{id}                  (вместе с её подтемами)
//	POST   /api/editor/subtopics       подтема       → сохранённая подтема
//	DELETE /api/editor/subtopics/{id}
//	POST   /api/editor/questions       вопрос        → сохранённый вопрос
//	POST   /api/editor/questions/import {questions}  → {questions}: все созданные вопросы
//	DELETE /api/editor/questions/{id}
//	POST   /api/editor/generate-wrong-answers        → три неверных ответа от ИИ
//	       /api/team/...                            командная игра, см. team_api.go
//
// Запросы редактора несут ID устройства в заголовке X-Device-Id; право на редактирование
// проверяет сама база (функции editor_* в sql/005–009).
func (a *app) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/login", a.login)
	mux.HandleFunc("GET /api/courses", a.courseList)
	mux.HandleFunc("POST /api/courses/{dir}/events", a.courseEvent)
	mux.HandleFunc("GET /api/courses/{dir}/{file}", a.courseMedia)
	mux.HandleFunc("GET /api/courses/{dir}/game/config", a.courseGameConfig)
	mux.HandleFunc("GET /api/courses/{dir}/game/{asset...}", a.courseGame)
	mux.HandleFunc("GET /api/editor", a.editorLoad)
	mux.HandleFunc("GET /api/editor/game-plan", a.gamePlan)
	mux.HandleFunc("POST /api/editor/topics", a.saveTopic)
	mux.HandleFunc("DELETE /api/editor/topics/{id}", a.deleteTopic)
	mux.HandleFunc("POST /api/editor/subtopics", a.saveSubtopic)
	mux.HandleFunc("DELETE /api/editor/subtopics/{id}", a.deleteSubtopic)
	mux.HandleFunc("POST /api/editor/questions", a.saveQuestion)
	mux.HandleFunc("POST /api/editor/questions/import", a.importQuestions)
	mux.HandleFunc("DELETE /api/editor/questions/{id}", a.deleteQuestion)
	mux.HandleFunc("POST /api/editor/generate-wrong-answers", a.generateWrongAnswers)
	a.teamRoutes(mux)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "Нет такого запроса")
	})
	mux.Handle("/", noCache(a.static))
	return mux
}

// ID устройства создаёт страница (случайный UUID); принимаем только безопасные символы.
var deviceIDRe = regexp.MustCompile(`^[A-Za-z0-9._:-]{8,200}$`)

func (a *app) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		DeviceID string `json:"device_id"`
		LinkGame string `json:"link_game_id"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if !deviceIDRe.MatchString(in.DeviceID) {
		writeError(w, http.StatusBadRequest, "Некорректный ID устройства")
		return
	}
	if gameIDRe.MatchString(in.LinkGame) {
		data, err := a.loginViaTeamLink(r.Context(), in.DeviceID, in.LinkGame)
		if err == nil {
			writeFirstRow(w, "login_via_team_link", data)
			return
		}
		if r.Context().Err() != nil {
			return
		}
		// Вход должен работать и до установки 013, и для партий только в памяти.
		var de *dbError
		if !errors.As(err, &de) || de.Code != "P0002" {
			log.Printf("team: не удалось учесть приглашение (%T), обычный вход", err)
		}
	}
	data, err := a.db.rpc(r.Context(), "user_auto_login", map[string]any{"device_id": in.DeviceID})
	if err != nil {
		writeDBError(w, "user_auto_login", err)
		return
	}
	writeFirstRow(w, "user_auto_login", data)
}

func (a *app) loginViaTeamLink(ctx context.Context, device, game string) (json.RawMessage, error) {
	args := map[string]any{"p_device_id": device, "p_game_id": game}
	for attempt := 0; ; attempt++ {
		data, err := a.db.rpc(ctx, "login_via_team_link", args)
		var de *dbError
		if attempt >= 2 || !errors.As(err, &de) || de.Code != "P0002" || a.team == nil || a.team.storeOff.Load() {
			return data, err
		}
		// Новая партия может уже быть в памяти, но ещё ждать первой записи в базу.
		a.team.mu.Lock()
		exists := a.team.games[game] != nil
		a.team.mu.Unlock()
		if !exists {
			return nil, err
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(600 * time.Millisecond):
		}
	}
}

// deviceID берёт ID устройства из заголовка; если его нет, отвечает 401.
func deviceID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.Header.Get("X-Device-Id")
	if !deviceIDRe.MatchString(id) {
		writeError(w, http.StatusUnauthorized, "Нет ID устройства: обновите страницу")
		return "", false
	}
	return id, true
}

// editorLoad отдаёт всё, что нужно редактору при открытии: сложности, темы, подтемы,
// вопросы и пределы длины текстов.
func (a *app) editorLoad(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	fns := []string{"editor_list_difficulties", "editor_list_topics", "editor_list_subtopics", "editor_list_questions", "editor_get_limits"}
	keys := []string{"difficulties", "topics", "subtopics", "questions", "limits"}
	res := make([]json.RawMessage, len(fns))
	errs := make([]error, len(fns))
	var wg sync.WaitGroup
	for i, fn := range fns {
		wg.Add(1)
		go func(i int, fn string) {
			defer wg.Done()
			res[i], errs[i] = a.db.rpc(r.Context(), fn, map[string]any{"device_id": dev})
		}(i, fn)
	}
	wg.Wait()
	out := map[string]any{}
	for i := range fns {
		if errs[i] != nil {
			writeDBError(w, fns[i], errs[i])
			return
		}
		out[keys[i]] = res[i]
	}
	lim, err := parseLimits(res[4])
	if err != nil {
		log.Printf("editor_get_limits: %v", err)
		writeError(w, http.StatusBadGateway, "Неожиданный ответ базы данных")
		return
	}
	out["limits"] = lim
	writeJSON(w, http.StatusOK, out)
}

// textLimits — сколько символов самое большее в тексте вопроса и в каждом варианте ответа
// (banquiz.text_limits() в sql/007_limits_import.sql).
type textLimits struct {
	QuestionText int `json:"question_text"`
	Answer       int `json:"answer"`
}

func parseLimits(data json.RawMessage) (textLimits, error) {
	var rows []textLimits
	if err := json.Unmarshal(data, &rows); err != nil || len(rows) != 1 || rows[0].QuestionText <= 0 || rows[0].Answer <= 0 {
		return textLimits{}, fmt.Errorf("неожиданный ответ базы: %.300s", data)
	}
	return rows[0], nil
}

// loadLimits читает пределы длины и заодно проверяет право на редактирование: при ошибке
// сам отвечает клиенту и возвращает false.
func (a *app) loadLimits(w http.ResponseWriter, r *http.Request, dev string) (textLimits, bool) {
	data, err := a.db.rpc(r.Context(), "editor_get_limits", map[string]any{"device_id": dev})
	if err != nil {
		writeDBError(w, "editor_get_limits", err)
		return textLimits{}, false
	}
	lim, err := parseLimits(data)
	if err != nil {
		log.Printf("editor_get_limits: %v", err)
		writeError(w, http.StatusBadGateway, "Неожиданный ответ базы данных")
		return textLimits{}, false
	}
	return lim, true
}

// Ключи config: сколько вопросов каждого типа самое большее уходит на одну партию.
// По ним статистика редактора считает, на сколько партий хватит активных вопросов.
var gamePlanKeys = []struct{ kind, key string }{
	{"number", "bi.plan.quantity.numbers.question.game"},
	{"choice", "bi.plan.quantity.options.question.game"},
}

// planValue — одна настройка партии. PerGame пустое, если записи в config нет или в ней не
// целое неотрицательное число; Value — что записано в config как есть (пустое, если записи нет).
type planValue struct {
	Key     string  `json:"key"`
	Value   *string `json:"value"`
	PerGame *int    `json:"per_game"`
}

// gamePlan отдаёт настройки партии по типам вопросов:
// {"number": {key, value, per_game}, "choice": {...}}.
func (a *app) gamePlan(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	keys := make([]string, len(gamePlanKeys))
	for i, k := range gamePlanKeys {
		keys[i] = k.key
	}
	data, err := a.db.rpc(r.Context(), "editor_get_config", map[string]any{"device_id": dev, "config_keys": keys})
	if err != nil {
		writeDBError(w, "editor_get_config", err)
		return
	}
	var rows []struct {
		Key   string `json:"key"`
		Value string `json:"value"`
	}
	if err := json.Unmarshal(data, &rows); err != nil {
		log.Printf("editor_get_config: неожиданный ответ базы: %.300s", data)
		writeError(w, http.StatusBadGateway, "Неожиданный ответ базы данных")
		return
	}
	values := map[string]string{}
	for _, row := range rows {
		values[row.Key] = row.Value
	}
	out := map[string]planValue{}
	for _, k := range gamePlanKeys {
		p := planValue{Key: k.key}
		if v, ok := values[k.key]; ok {
			p.Value = &v
			if n, err := strconv.Atoi(strings.TrimSpace(v)); err == nil && n >= 0 {
				p.PerGame = &n
			}
		}
		out[k.kind] = p
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *app) saveTopic(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	var in struct {
		ID          *int64  `json:"id"`
		Name        string  `json:"name"`
		Description *string `json:"description"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	data, err := a.db.rpc(r.Context(), "editor_save_topic", map[string]any{
		"device_id":         dev,
		"topic_id":          in.ID,
		"topic_name":        in.Name,
		"topic_description": in.Description,
	})
	if err != nil {
		writeDBError(w, "editor_save_topic", err)
		return
	}
	writeFirstRow(w, "editor_save_topic", data)
}

func (a *app) deleteTopic(w http.ResponseWriter, r *http.Request) {
	a.deleteByID(w, r, "editor_delete_topic", "topic_id")
}

// saveSubtopic создаёт подтему в теме topic_id или, если есть id, меняет её название и
// описание. Тему у существующей подтемы база не меняет: topic_id тогда не учитывается.
func (a *app) saveSubtopic(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	var in struct {
		ID          *int64  `json:"id"`
		TopicID     *int64  `json:"topic_id"`
		Name        string  `json:"name"`
		Description *string `json:"description"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	data, err := a.db.rpc(r.Context(), "editor_save_subtopic", map[string]any{
		"device_id":            dev,
		"subtopic_id":          in.ID,
		"parent_topic_id":      in.TopicID,
		"subtopic_name":        in.Name,
		"subtopic_description": in.Description,
	})
	if err != nil {
		writeDBError(w, "editor_save_subtopic", err)
		return
	}
	writeFirstRow(w, "editor_save_subtopic", data)
}

func (a *app) deleteSubtopic(w http.ResponseWriter, r *http.Request) {
	a.deleteByID(w, r, "editor_delete_subtopic", "subtopic_id")
}

// questionInput — карточка вопроса со страницы. Поля для другого типа вопроса не нужны и
// приходят пустыми; что обязательно, проверяет функция базы.
type questionInput struct {
	ID            *int64       `json:"id"`
	Kind          string       `json:"kind"`
	Text          string       `json:"text"`
	DifficultyID  *int         `json:"difficulty_id"`
	TopicIDs      []int64      `json:"topic_ids"`
	SubtopicIDs   []int64      `json:"subtopic_ids"` // только подтемы тем из topic_ids
	Explanation   *string      `json:"explanation"`
	IsActive      *bool        `json:"is_active"`
	CorrectAnswer *string      `json:"correct_answer"`
	WrongAnswer1  *string      `json:"wrong_answer_1"`
	WrongAnswer2  *string      `json:"wrong_answer_2"`
	WrongAnswer3  *string      `json:"wrong_answer_3"`
	Answer        *json.Number `json:"answer"`
	MinValue      *json.Number `json:"min_value"`
	MaxValue      *json.Number `json:"max_value"`
}

// questionArgs — поля вопроса с именами параметров editor_save_question (без device_id и
// question_id). Те же имена ждёт editor_import_questions у каждого вопроса списка.
func questionArgs(in questionInput) map[string]any {
	topics := in.TopicIDs
	if topics == nil {
		topics = []int64{} // без тем уходит пустой массив, а не null
	}
	// subtopic_ids, наоборот, уходит как есть: null — «подтемы не менять». Так страница,
	// открытая до обновления сервера и о подтемах не знающая, не сотрёт их при сохранении
	return map[string]any{
		"kind":           in.Kind,
		"question_text":  in.Text,
		"difficulty_id":  in.DifficultyID,
		"topic_ids":      topics,
		"subtopic_ids":   in.SubtopicIDs,
		"explanation":    in.Explanation,
		"is_active":      in.IsActive,
		"correct_answer": in.CorrectAnswer,
		"wrong_answer_1": in.WrongAnswer1,
		"wrong_answer_2": in.WrongAnswer2,
		"wrong_answer_3": in.WrongAnswer3,
		"answer":         in.Answer,
		"min_value":      in.MinValue,
		"max_value":      in.MaxValue,
	}
}

func (a *app) saveQuestion(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	var in questionInput
	if !readJSON(w, r, &in) {
		return
	}
	args := questionArgs(in)
	args["device_id"] = dev
	args["question_id"] = in.ID
	data, err := a.db.rpc(r.Context(), "editor_save_question", args)
	if err != nil {
		writeDBError(w, "editor_save_question", err)
		return
	}
	writeFirstRow(w, "editor_save_question", data)
}

// Массовая загрузка за один раз: не больше вопросов (столько же пропускает
// editor_import_questions) и не больше байт в запросе.
const (
	maxImportQuestions = 500
	maxImportBody      = 4 << 20
)

// importQuestions создаёт вопросы из файла, загруженного в редакторе. Файл разбирает
// страница: находит темы и сложность по названиям, отсеивает вопросы с ошибками и повторы и
// присылает остальные в том же виде, что карточка вопроса, плюс no — номер вопроса в файле
// (им подписана ошибка). Каждый вопрос заново проверяет база; сохраняются все или ни одного.
func (a *app) importQuestions(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	var in struct {
		Questions []struct {
			questionInput
			No *int `json:"no"`
		} `json:"questions"`
	}
	if !readJSONLimit(w, r, &in, maxImportBody) {
		return
	}
	if len(in.Questions) == 0 {
		writeError(w, http.StatusBadRequest, "Нет вопросов для загрузки")
		return
	}
	if len(in.Questions) > maxImportQuestions {
		writeError(w, http.StatusBadRequest,
			fmt.Sprintf("За один раз можно загрузить не больше %d вопросов, а прислано %d. Разделите файл на части",
				maxImportQuestions, len(in.Questions)))
		return
	}
	items := make([]map[string]any, len(in.Questions))
	for i, q := range in.Questions {
		items[i] = questionArgs(q.questionInput) // id не передаём: загрузка только создаёт вопросы
		no := i + 1
		if q.No != nil && *q.No > 0 {
			no = *q.No
		}
		items[i]["no"] = no
	}
	data, err := a.db.rpc(r.Context(), "editor_import_questions", map[string]any{"device_id": dev, "questions": items})
	if err != nil {
		writeDBError(w, "editor_import_questions", err)
		return
	}
	var rows []json.RawMessage
	if err := json.Unmarshal(data, &rows); err != nil || len(rows) != len(items) {
		log.Printf("editor_import_questions: неожиданный ответ базы (%d вопросов): %.300s", len(items), data)
		writeError(w, http.StatusBadGateway, "Неожиданный ответ базы данных")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"questions": rows})
}

func (a *app) deleteQuestion(w http.ResponseWriter, r *http.Request) {
	a.deleteByID(w, r, "editor_delete_question", "question_id")
}

func (a *app) generateWrongAnswers(w http.ResponseWriter, r *http.Request) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	var in struct {
		Text          string `json:"text"`
		CorrectAnswer string `json:"correct_answer"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	in.Text = strings.TrimSpace(in.Text)
	in.CorrectAnswer = strings.TrimSpace(in.CorrectAnswer)
	if in.Text == "" || in.CorrectAnswer == "" {
		writeError(w, http.StatusBadRequest, "Введите текст вопроса и правильный ответ")
		return
	}
	// пределы нужны ИИ (ответ не длиннее предела), а запрос заодно проверяет право
	lim, ok := a.loadLimits(w, r, dev)
	if !ok {
		return
	}
	if a.ai == nil {
		writeError(w, http.StatusServiceUnavailable, "Генерация через ИИ не настроена на сервере")
		return
	}
	answers, err := a.ai.generateWrongAnswers(r.Context(), in.Text, in.CorrectAnswer, lim.Answer)
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return
		}
		log.Printf("generate wrong answers: %v", err)
		writeError(w, http.StatusBadGateway, "Не удалось придумать ответы через ИИ. Попробуйте ещё раз")
		return
	}
	writeJSON(w, http.StatusOK, map[string][]string{"answers": answers})
}

func (a *app) deleteByID(w http.ResponseWriter, r *http.Request, fn, param string) {
	dev, ok := deviceID(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "Некорректный номер")
		return
	}
	if _, err := a.db.rpc(r.Context(), fn, map[string]any{"device_id": dev, param: id}); err != nil {
		writeDBError(w, fn, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"id": id})
}

// ---------------------------------------------------------------- ответы

func readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	return readJSONLimit(w, r, v, 64<<10)
}

func readJSONLimit(w http.ResponseWriter, r *http.Request, v any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, http.StatusRequestEntityTooLarge, "Слишком большой запрос: разделите его на части")
			return false
		}
		writeError(w, http.StatusBadRequest, "Некорректный запрос")
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// writeFirstRow: функции базы возвращают таблицу; нашим запросам нужна её единственная строка.
func writeFirstRow(w http.ResponseWriter, fn string, data json.RawMessage) {
	var rows []json.RawMessage
	if err := json.Unmarshal(data, &rows); err != nil || len(rows) != 1 {
		log.Printf("%s: неожиданный ответ базы: %.300s", fn, data)
		writeError(w, http.StatusBadGateway, "Неожиданный ответ базы данных")
		return
	}
	writeJSON(w, http.StatusOK, rows[0])
}

// writeDBError переводит ошибку базы в ответ. Тексты ошибок наших функций написаны для
// людей (sql/005_editor.sql), их показываем как есть; остальное пишем в журнал.
func writeDBError(w http.ResponseWriter, fn string, err error) {
	var de *dbError
	if errors.As(err, &de) {
		switch de.Code {
		case "42501":
			log.Printf("%s: %v", fn, err)
			writeError(w, http.StatusForbidden, "Нет права на это действие")
			return
		case "22023":
			writeError(w, http.StatusBadRequest, de.Message)
			return
		case "P0002":
			writeError(w, http.StatusNotFound, de.Message)
			return
		case "23505", "23503":
			writeError(w, http.StatusConflict, de.Message)
			return
		case "PGRST202": // PostgREST не нашёл функцию: новый скрипт из sql/ ещё не выполнен
			log.Printf("%s: %v", fn, err)
			writeError(w, http.StatusBadGateway, "В базе нет функции "+fn+": выполните новые скрипты из banquiz/sql")
			return
		}
	}
	log.Printf("%s: %v", fn, err)
	if errors.Is(err, context.Canceled) {
		return
	}
	writeError(w, http.StatusBadGateway, "Ошибка базы данных, попробуйте ещё раз")
}

// noCache отдаёт файлы страницы (только GET и HEAD). Страница маленькая, пусть браузер всегда
// проверяет, не обновилась ли она.
func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		h.ServeHTTP(w, r)
	})
}
