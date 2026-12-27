package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
)

// fakeDB записывает вызовы и отвечает заготовками.
type fakeDB struct {
	mu     sync.Mutex
	calls  []call
	reply  func(fn string, args map[string]any) (json.RawMessage, error)
	config map[string]string
}

type call struct {
	fn   string
	args map[string]any
}

func (f *fakeDB) rpc(_ context.Context, fn string, args any) (json.RawMessage, error) {
	// как настоящий клиент: аргументы уходят JSON-ом
	b, _ := json.Marshal(args)
	var m map[string]any
	json.Unmarshal(b, &m)
	f.mu.Lock()
	f.calls = append(f.calls, call{fn, m})
	f.mu.Unlock()
	return f.reply(fn, m)
}

func (f *fakeDB) configValue(_ context.Context, key string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if v, ok := f.config[key]; ok {
		return v, nil
	}
	return "", errors.New("настройка не найдена")
}

func (f *fakeDB) last(t *testing.T) call {
	t.Helper()
	if len(f.calls) == 0 {
		t.Fatal("база не вызывалась")
	}
	return f.calls[len(f.calls)-1]
}

func newTestApp(reply func(string, map[string]any) (json.RawMessage, error)) (*app, *fakeDB) {
	db := &fakeDB{reply: reply}
	web := fstest.MapFS{"index.html": {Data: []byte("<!doctype html><title>banquiz</title>")}}
	return &app{db: db, config: db, static: http.FileServer(http.FS(web))}, db
}

func do(t *testing.T, h http.Handler, method, path, device, body string) (int, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if device != "" {
		req.Header.Set("X-Device-Id", device)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var out map[string]any
	json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

const dev = "0b9d7c1e-5a4f-4e43-9c55-2f1f0f6b8a11"

func TestLogin(t *testing.T) {
	a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
		return json.RawMessage(`[{"user_id":"u1","user_privileges":[{"id":1,"code":"play"},{"id":2,"code":"manage_content"}],"balance":0}]`), nil
	})
	h := a.routes()

	code, out := do(t, h, "POST", "/api/login", "", `{"device_id":"`+dev+`"}`)
	if code != 200 || out["user_id"] != "u1" || len(out["user_privileges"].([]any)) != 2 {
		t.Fatalf("login: %d %v", code, out)
	}
	if c := db.last(t); c.fn != "user_auto_login" || c.args["device_id"] != dev {
		t.Fatalf("вызов: %+v", c)
	}

	for _, body := range []string{`{}`, `{"device_id":"короткий"}`, `{"device_id":"a b c d e f g h"}`, `не json`} {
		if code, _ := do(t, h, "POST", "/api/login", "", body); code != 400 {
			t.Errorf("%s: ждали 400, получили %d", body, code)
		}
	}
}

func TestLoginViaTeamLink(t *testing.T) {
	const game = "11111111-1111-4111-8111-111111111111"
	const body = `{"device_id":"` + dev + `","link_game_id":"` + game + `","inviter_id":"fake","was_new":true}`
	for _, failure := range []string{"", "PGRST202", "P0002"} {
		a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
			if fn == "login_via_team_link" && failure != "" {
				return nil, &dbError{Code: failure}
			}
			return json.RawMessage(`[{"user_id":"guest","user_privileges":[{"code":"play"}],"balance":0}]`), nil
		})
		code, out := do(t, a.routes(), "POST", "/api/login", "", body)
		if code != 200 || out["user_id"] != "guest" || len(db.calls) == 0 {
			t.Fatalf("вход по приглашению: %d %v", code, out)
		}
		first := db.calls[0]
		if first.fn != "login_via_team_link" || len(first.args) != 2 || first.args["p_device_id"] != dev || first.args["p_game_id"] != game {
			t.Fatalf("аргументы приглашения: %+v", first)
		}
		if failure == "" && len(db.calls) != 1 || failure != "" && db.last(t).fn != "user_auto_login" {
			t.Fatalf("вызовы при ошибке %q: %+v", failure, db.calls)
		}
	}
}

func TestEditorNeedsDevice(t *testing.T) {
	a, db := newTestApp(func(string, map[string]any) (json.RawMessage, error) { return json.RawMessage(`[]`), nil })
	h := a.routes()
	for _, rq := range [][2]string{{"GET", "/api/editor"}, {"POST", "/api/editor/topics"}, {"DELETE", "/api/editor/topics/1"},
		{"POST", "/api/editor/subtopics"}, {"DELETE", "/api/editor/subtopics/1"},
		{"POST", "/api/editor/questions"}, {"DELETE", "/api/editor/questions/1"}, {"POST", "/api/editor/generate-wrong-answers"},
		{"GET", "/api/editor/game-plan"}, {"POST", "/api/editor/questions/import"}} {
		if code, _ := do(t, h, rq[0], rq[1], "", `{}`); code != 401 {
			t.Errorf("%s %s без устройства: %d", rq[0], rq[1], code)
		}
	}
	if len(db.calls) != 0 {
		t.Fatalf("без устройства база не должна вызываться: %+v", db.calls)
	}
}

func TestEditorLoad(t *testing.T) {
	a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
		switch fn {
		case "editor_list_difficulties":
			return json.RawMessage(`[{"id":1,"name":"Легкий","sort_order":10}]`), nil
		case "editor_list_topics":
			return json.RawMessage(`[{"id":5,"name":"HR","description":null,"question_count":1}]`), nil
		case "editor_list_subtopics":
			return json.RawMessage(`[{"id":7,"topic_id":5,"name":"Адаптация","description":null,"question_count":1}]`), nil
		case "editor_get_limits":
			return json.RawMessage(limitsReply), nil
		}
		return json.RawMessage(`[{"id":9,"kind":"choice","topic_ids":[5],"subtopic_ids":[7]}]`), nil
	})
	code, out := do(t, a.routes(), "GET", "/api/editor", dev, "")
	if code != 200 || len(out["difficulties"].([]any)) != 1 || len(out["topics"].([]any)) != 1 || len(out["questions"].([]any)) != 1 {
		t.Fatalf("%d %v", code, out)
	}
	if subs, ok := out["subtopics"].([]any); !ok || len(subs) != 1 || subs[0].(map[string]any)["topic_id"] != 5.0 {
		t.Fatalf("subtopics = %v", out["subtopics"])
	}
	// пределы приходят объектом, а не строкой таблицы
	if lim, ok := out["limits"].(map[string]any); !ok || lim["question_text"] != 134.0 || lim["answer"] != 35.0 {
		t.Fatalf("limits = %v", out["limits"])
	}
	if len(db.calls) != 5 {
		t.Fatalf("вызовы: %+v", db.calls)
	}
	for _, c := range db.calls {
		if c.args["device_id"] != dev {
			t.Fatalf("%s без device_id: %v", c.fn, c.args)
		}
	}
}

func TestEditorLoadBadLimits(t *testing.T) {
	for _, reply := range []string{`[]`, `{"question_text":134}`, `[{"question_text":0,"answer":35}]`} {
		a, _ := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
			if fn == "editor_get_limits" {
				return json.RawMessage(reply), nil
			}
			return json.RawMessage(`[]`), nil
		})
		if code, _ := do(t, a.routes(), "GET", "/api/editor", dev, ""); code != 502 {
			t.Errorf("%s: ждали 502, получили %d", reply, code)
		}
	}
}

func TestImportQuestions(t *testing.T) {
	var reply string
	a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
		return json.RawMessage(reply), nil
	})
	h := a.routes()

	reply = `[{"id":11,"kind":"choice"},{"id":12,"kind":"number"}]`
	body := `{"questions":[
	  {"no":3,"id":77,"kind":"choice","text":"Столица Франции?","difficulty_id":1,"topic_ids":[5],"subtopic_ids":[8],
	   "correct_answer":"Париж","wrong_answer_1":"Лион","wrong_answer_2":"Ницца","wrong_answer_3":"Марсель","explanation":null},
	  {"kind":"number","text":"Сколько?","difficulty_id":2,"answer":1945,"min_value":1900,"is_active":false}]}`
	code, out := do(t, h, "POST", "/api/editor/questions/import", dev, body)
	if code != 200 {
		t.Fatalf("%d %v", code, out)
	}
	if qs, ok := out["questions"].([]any); !ok || len(qs) != 2 || qs[1].(map[string]any)["id"] != 12.0 {
		t.Fatalf("questions = %v", out["questions"])
	}
	c := db.last(t)
	items, _ := c.args["questions"].([]any)
	if c.fn != "editor_import_questions" || c.args["device_id"] != dev || len(items) != 2 {
		t.Fatalf("вызов: %+v", c)
	}
	first, second := items[0].(map[string]any), items[1].(map[string]any)
	want := map[string]any{"no": 3.0, "kind": "choice", "question_text": "Столица Франции?", "difficulty_id": 1.0,
		"correct_answer": "Париж", "wrong_answer_3": "Марсель", "answer": nil}
	for k, v := range want {
		if first[k] != v {
			t.Errorf("первый: %s = %v, ждали %v", k, first[k], v)
		}
	}
	if _, ok := first["question_id"]; ok {
		t.Errorf("загрузка только создаёт вопросы, question_id передавать нельзя: %v", first)
	}
	// без no — место в списке; без тем — пустой массив
	if second["no"] != 2.0 || second["answer"] != 1945.0 || second["min_value"] != 1900.0 || second["is_active"] != false {
		t.Errorf("второй: %v", second)
	}
	if ids, ok := second["topic_ids"].([]any); !ok || len(ids) != 0 {
		t.Errorf("второй: topic_ids = %v", second["topic_ids"])
	}
	if ids, ok := first["subtopic_ids"].([]any); !ok || len(ids) != 1 || ids[0] != 8.0 {
		t.Errorf("первый: subtopic_ids = %v", first["subtopic_ids"])
	}

	// база вернула не столько вопросов, сколько отправили
	reply = `[{"id":11}]`
	if code, _ := do(t, h, "POST", "/api/editor/questions/import", dev, body); code != 502 {
		t.Errorf("неполный ответ базы: %d", code)
	}

	// пустой список и слишком длинный список в базу не уходят
	calls := len(db.calls)
	if code, _ := do(t, h, "POST", "/api/editor/questions/import", dev, `{"questions":[]}`); code != 400 {
		t.Errorf("пустой список: %d", code)
	}
	many := `{"questions":[` + strings.TrimSuffix(strings.Repeat(`{"kind":"choice"},`, maxImportQuestions+1), ",") + `]}`
	if code, out := do(t, h, "POST", "/api/editor/questions/import", dev, many); code != 400 || !strings.Contains(out["error"].(string), "500") {
		t.Errorf("слишком много вопросов: %d %v", code, out)
	}
	huge := `{"questions":[{"kind":"choice","text":"` + strings.Repeat("я", maxImportBody) + `"}]}`
	if code, _ := do(t, h, "POST", "/api/editor/questions/import", dev, huge); code != 413 {
		t.Errorf("слишком большой запрос: %d", code)
	}
	if len(db.calls) != calls {
		t.Errorf("отклонённые запросы не должны вызывать базу: %+v", db.calls[calls:])
	}

	// ошибку проверки база подписывает номером вопроса: показываем как есть
	a, _ = newTestApp(func(string, map[string]any) (json.RawMessage, error) {
		return nil, &dbError{Code: "22023", Message: "Вопрос № 3: Текст вопроса длиннее 134 символов: сейчас 140. Сократите его", Status: 400}
	})
	if code, out := do(t, a.routes(), "POST", "/api/editor/questions/import", dev, body); code != 400 || !strings.HasPrefix(out["error"].(string), "Вопрос № 3:") {
		t.Errorf("ошибка проверки: %d %v", code, out)
	}
}

func TestGamePlan(t *testing.T) {
	reply := `[{"key":"bi.plan.quantity.numbers.question.game","value":" 6 "}]`
	a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
		return json.RawMessage(reply), nil
	})
	h := a.routes()

	// записи с вариантами в config нет
	code, out := do(t, h, "GET", "/api/editor/game-plan", dev, "")
	if code != 200 {
		t.Fatalf("%d %v", code, out)
	}
	c := db.last(t)
	keys, _ := c.args["config_keys"].([]any)
	if c.fn != "editor_get_config" || c.args["device_id"] != dev || len(keys) != 2 ||
		keys[0] != "bi.plan.quantity.numbers.question.game" || keys[1] != "bi.plan.quantity.options.question.game" {
		t.Fatalf("вызов: %+v", c)
	}
	num := out["number"].(map[string]any)
	if num["key"] != "bi.plan.quantity.numbers.question.game" || num["value"] != " 6 " || num["per_game"] != 6.0 {
		t.Errorf("number = %v", num)
	}
	choice := out["choice"].(map[string]any)
	if choice["key"] != "bi.plan.quantity.options.question.game" || choice["value"] != nil || choice["per_game"] != nil {
		t.Errorf("choice = %v", choice)
	}

	// в config не целое неотрицательное число: value как есть, per_game пустое
	for _, v := range []string{"abc", "-1", "2.5", ""} {
		reply = `[{"key":"bi.plan.quantity.options.question.game","value":"` + v + `"},
		          {"key":"bi.plan.quantity.numbers.question.game","value":"0"}]`
		_, out = do(t, h, "GET", "/api/editor/game-plan", dev, "")
		choice := out["choice"].(map[string]any)
		if choice["value"] != v || choice["per_game"] != nil {
			t.Errorf("%q: choice = %v", v, choice)
		}
		if num := out["number"].(map[string]any); num["per_game"] != 0.0 {
			t.Errorf("%q: number = %v", v, num)
		}
	}

	reply = `{"не":"массив"}`
	if code, _ := do(t, h, "GET", "/api/editor/game-plan", dev, ""); code != 502 {
		t.Errorf("неожиданный ответ базы: %d", code)
	}
}

func TestSaveQuestionMapsFields(t *testing.T) {
	a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
		return json.RawMessage(`[{"id":3,"kind":"number"}]`), nil
	})
	// device_id в теле игнорируется: устройство берётся только из заголовка
	body := `{"device_id":"чужое-устройство","kind":"number","text":"Сколько?","difficulty_id":2,
	          "topic_ids":[4,7],"subtopic_ids":[9],"answer":21.5,"min_value":0,"max_value":100,"is_active":false}`
	code, out := do(t, a.routes(), "POST", "/api/editor/questions", dev, body)
	if code != 200 || out["id"].(float64) != 3 {
		t.Fatalf("%d %v", code, out)
	}
	c := db.last(t)
	want := map[string]any{"device_id": dev, "kind": "number", "question_text": "Сколько?", "difficulty_id": 2.0,
		"answer": 21.5, "min_value": 0.0, "max_value": 100.0, "is_active": false, "question_id": nil}
	for k, v := range want {
		if c.args[k] != v {
			t.Errorf("%s = %v, ждали %v", k, c.args[k], v)
		}
	}
	if ids := c.args["topic_ids"].([]any); len(ids) != 2 || ids[1] != 7.0 {
		t.Errorf("topic_ids = %v", c.args["topic_ids"])
	}
	if ids := c.args["subtopic_ids"].([]any); len(ids) != 1 || ids[0] != 9.0 {
		t.Errorf("subtopic_ids = %v", c.args["subtopic_ids"])
	}

	// без тем уходит пустой массив, а не null
	do(t, a.routes(), "POST", "/api/editor/questions", dev, `{"kind":"choice","text":"x"}`)
	if ids, ok := db.last(t).args["topic_ids"].([]any); !ok || len(ids) != 0 {
		t.Errorf("topic_ids без тем = %v", db.last(t).args["topic_ids"])
	}
	// страница не прислала подтемы — уходит null («не менять»), а пустой список остаётся пустым
	if v, ok := db.last(t).args["subtopic_ids"]; !ok || v != nil {
		t.Errorf("subtopic_ids не присланы: %v (есть: %v)", v, ok)
	}
	do(t, a.routes(), "POST", "/api/editor/questions", dev, `{"kind":"choice","text":"x","subtopic_ids":[]}`)
	if ids, ok := db.last(t).args["subtopic_ids"].([]any); !ok || len(ids) != 0 {
		t.Errorf("пустые subtopic_ids = %v", db.last(t).args["subtopic_ids"])
	}
}

func TestSubtopicSaveAndDelete(t *testing.T) {
	a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
		if fn == "editor_save_subtopic" {
			return json.RawMessage(`[{"id":7,"topic_id":4,"name":"Адаптация","description":null,"question_count":0}]`), nil
		}
		return json.RawMessage(`7`), nil
	})
	h := a.routes()

	code, out := do(t, h, "POST", "/api/editor/subtopics", dev, `{"topic_id":4,"name":"Адаптация","description":"новички"}`)
	if code != 200 || out["id"] != 7.0 || out["topic_id"] != 4.0 {
		t.Fatalf("%d %v", code, out)
	}
	c := db.last(t)
	want := map[string]any{"device_id": dev, "subtopic_id": nil, "parent_topic_id": 4.0,
		"subtopic_name": "Адаптация", "subtopic_description": "новички"}
	for k, v := range want {
		if got, ok := c.args[k]; !ok || got != v {
			t.Errorf("%s = %v, ждали %v", k, got, v)
		}
	}
	do(t, h, "POST", "/api/editor/subtopics", dev, `{"id":7,"topic_id":4,"name":"Адаптация"}`)
	if c := db.last(t); c.args["subtopic_id"] != 7.0 {
		t.Errorf("изменение: %v", c.args)
	}

	code, _ = do(t, h, "DELETE", "/api/editor/subtopics/7", dev, "")
	if c := db.last(t); code != 200 || c.fn != "editor_delete_subtopic" || c.args["subtopic_id"] != 7.0 {
		t.Errorf("delete: %d %+v", code, c)
	}
}

func TestTopicAndDelete(t *testing.T) {
	a, db := newTestApp(func(fn string, args map[string]any) (json.RawMessage, error) {
		if fn == "editor_save_topic" {
			return json.RawMessage(`[{"id":4,"name":"HR","description":null,"question_count":0}]`), nil
		}
		return json.RawMessage(`4`), nil
	})
	h := a.routes()
	code, out := do(t, h, "POST", "/api/editor/topics", dev, `{"id":4,"name":"HR","description":"кадры"}`)
	if code != 200 || out["name"] != "HR" {
		t.Fatalf("%d %v", code, out)
	}
	if c := db.last(t); c.args["topic_id"] != 4.0 || c.args["topic_name"] != "HR" || c.args["topic_description"] != "кадры" {
		t.Errorf("save_topic: %v", c.args)
	}
	code, _ = do(t, h, "DELETE", "/api/editor/questions/12", dev, "")
	if c := db.last(t); code != 200 || c.fn != "editor_delete_question" || c.args["question_id"] != 12.0 {
		t.Errorf("delete: %d %+v", code, c)
	}
	if code, _ := do(t, h, "DELETE", "/api/editor/topics/abc", dev, ""); code != 400 {
		t.Errorf("delete abc: %d", code)
	}
}

func TestDBErrors(t *testing.T) {
	cases := []struct {
		code   string
		status int
		msg    string
	}{
		{"22023", 400, "Введите текст вопроса"},
		{"42501", 403, "Нет права на это действие"},
		{"P0002", 404, "Вопрос не найден"},
		{"23505", 409, "Тема «HR» уже есть"},
		{"23503", 409, "На этот вопрос уже отвечали"},
		{"XX000", 502, "Ошибка базы данных, попробуйте ещё раз"},
		{"PGRST202", 502, "В базе нет функции editor_save_question: выполните новые скрипты из banquiz/sql"},
	}
	for _, c := range cases {
		a, _ := newTestApp(func(string, map[string]any) (json.RawMessage, error) {
			return nil, &dbError{Code: c.code, Message: c.msg, Status: 400}
		})
		status, out := do(t, a.routes(), "POST", "/api/editor/questions", dev, `{}`)
		if status != c.status || out["error"] != c.msg {
			t.Errorf("%s: %d %v, ждали %d %q", c.code, status, out, c.status, c.msg)
		}
	}
}

func TestStaticAndUnknownAPI(t *testing.T) {
	a, _ := newTestApp(nil)
	h := a.routes()
	req := httptest.NewRequest("GET", "/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "banquiz") || rec.Header().Get("Cache-Control") != "no-cache" {
		t.Fatalf("/: %d %q %q", rec.Code, rec.Body.String(), rec.Header().Get("Cache-Control"))
	}
	if code, _ := do(t, h, "GET", "/api/nothing", dev, ""); code != 404 {
		t.Errorf("/api/nothing: %d", code)
	}
}

func TestSupabaseClient(t *testing.T) {
	var got *http.Request
	var gotBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		if strings.HasSuffix(r.URL.Path, "/rpc/fail") {
			w.WriteHeader(500)
			w.Write([]byte(`{"code":"P0002","message":"Вопрос не найден","details":null,"hint":null}`))
			return
		}
		w.Write([]byte(`[{"ok":true}]`))
	}))
	defer srv.Close()

	// старый ключ (JWT): и apikey, и Authorization
	s, _ := newSupabase(srv.URL+"/", "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig")
	data, err := s.rpc(context.Background(), "user_auto_login", map[string]any{"device_id": dev})
	if err != nil || string(data) != `[{"ok":true}]` {
		t.Fatalf("%s %v", data, err)
	}
	if got.URL.Path != "/rest/v1/rpc/user_auto_login" || got.Header.Get("Content-Profile") != "banquiz" ||
		got.Header.Get("apikey") == "" || !strings.HasPrefix(got.Header.Get("Authorization"), "Bearer eyJ") ||
		!strings.Contains(gotBody, dev) {
		t.Fatalf("запрос: %s %v %s", got.URL.Path, got.Header, gotBody)
	}

	// новый секретный ключ: только apikey
	s, _ = newSupabase(srv.URL+"/rest/v1", "sb_secret_abc")
	s.rpc(context.Background(), "x", nil)
	if got.URL.Path != "/rest/v1/rpc/x" || got.Header.Get("Authorization") != "" || got.Header.Get("apikey") != "sb_secret_abc" {
		t.Fatalf("секретный ключ: %s %v", got.URL.Path, got.Header)
	}

	_, err = s.rpc(context.Background(), "fail", nil)
	de, ok := err.(*dbError)
	if !ok || de.Code != "P0002" || de.Message != "Вопрос не найден" {
		t.Fatalf("ошибка: %#v", err)
	}

	if _, err := newSupabase("", "k"); err == nil {
		t.Fatal("без адреса должна быть ошибка")
	}
}
