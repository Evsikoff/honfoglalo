package main

// Данные командной игры в Supabase. Вопросы и темы читаются из таблиц и представления
// editor_questions напрямую (секретным ключом сервера), партии пишутся в banquiz.team_games
// (sql/010_team_games.sql). Право «Играть» проверяет user_auto_login.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// maxQuestionPage — сколько вопросов читать одним ответом Supabase: полные строки
// editor_questions могут занимать ~20 КБ, а длинный ответ в локальной сети обрывается.
const maxQuestionPage = 40

type teamSupabase struct{ s *supabase }

// teamGet читает строки таблицы или представления. Если таблицы team_games нет, возвращает
// errTeamStoreMissing.
func (b teamSupabase) teamGet(ctx context.Context, path string, rows any) error {
	data, err := b.s.request(ctx, http.MethodGet, path, nil, "")
	if err != nil {
		return storeErr(err)
	}
	if err := json.Unmarshal(data, rows); err != nil {
		return fmt.Errorf("неожиданный ответ базы: %w", err)
	}
	return nil
}

// Оборванную страницу каталога или истории перечитываем один раз, не теряя
// уже загруженные страницы. Операции записи этот путь не используют.
func (b teamSupabase) lobbyGet(ctx context.Context, path string, rows any) error {
	err := b.teamGet(ctx, path, rows)
	if err == nil || ctx.Err() != nil || !temporaryLobbyError(err) {
		return err
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(500 * time.Millisecond):
		return b.teamGet(ctx, path, rows)
	}
}

func temporaryLobbyError(err error) bool {
	var db *dbError
	if errors.As(err, &db) {
		return db.Status == 408 || db.Status == 429 || db.Status >= 500
	}
	var network net.Error
	var syntax *json.SyntaxError
	return errors.As(err, &network) || errors.Is(err, io.ErrUnexpectedEOF) ||
		errors.Is(err, io.EOF) || errors.As(err, &syntax)
}

// Если одна страница так и не прочитана, весь набор непригоден.
// Прерываем остальные запросы и возвращаем причину первого сбоя.
func parallelLobbyReads(ctx context.Context, count int, read func(context.Context, int) error) error {
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	var wg sync.WaitGroup
	sem := make(chan struct{}, 4)
	for i := 0; i < count; i++ {
		sem <- struct{}{}
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			if err := read(ctx, i); err != nil {
				cancel(err)
			}
		}()
	}
	wg.Wait()
	return context.Cause(ctx)
}

func storeErr(err error) error {
	var de *dbError
	if errors.As(err, &de) && (de.Code == "PGRST205" || de.Code == "42P01") && strings.Contains(de.Message, "team_games") {
		return errTeamStoreMissing
	}
	return err
}

func (b teamSupabase) teamLogin(ctx context.Context, device string) (teamUser, error) {
	data, err := b.s.rpc(ctx, "user_auto_login", map[string]any{"device_id": device})
	if err != nil {
		return teamUser{}, err
	}
	var rows []struct {
		UserID     string `json:"user_id"`
		Privileges []struct {
			Code string `json:"code"`
		} `json:"user_privileges"`
	}
	if err := json.Unmarshal(data, &rows); err != nil || len(rows) != 1 || rows[0].UserID == "" {
		return teamUser{}, fmt.Errorf("user_auto_login: неожиданный ответ базы: %.300s", data)
	}
	u := teamUser{ID: rows[0].UserID}
	for _, p := range rows[0].Privileges {
		if p.Code == "play" {
			u.CanPlay = true
		}
	}
	return u, nil
}

// Для игры читаем только длительность, без прав редактора у игрока.
func (b teamSupabase) teamNumberSeconds(ctx context.Context) (int64, error) {
	value, err := b.s.configValue(ctx, "timer.number_sec")
	if err != nil {
		return 0, err
	}
	seconds, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
	if err != nil || seconds <= 0 || seconds > int64(math.MaxInt64/time.Second) {
		return 0, errors.New("ожидается положительное целое число секунд")
	}
	return seconds, nil
}

func (b teamSupabase) teamCatalog(ctx context.Context) (*teamCatalog, error) {
	var roles []struct {
		catalogSpecialty
		Links []struct {
			SubtopicID int64 `json:"subtopic_id"`
		} `json:"subtopic_specialties"`
	}
	if err := b.lobbyGet(ctx, "specialties?select=id,code,name,subtopic_specialties(subtopic_id)&order=id.asc", &roles); err != nil {
		return nil, err
	}
	c := &teamCatalog{}
	rolesBySub := map[int64][]int64{}
	for _, role := range roles {
		c.Specialties = append(c.Specialties, role.catalogSpecialty)
		for _, link := range role.Links {
			rolesBySub[link.SubtopicID] = append(rolesBySub[link.SubtopicID], role.ID)
		}
	}
	var diffs []struct {
		ID        int `json:"id"`
		SortOrder int `json:"sort_order"`
	}
	if err := b.lobbyGet(ctx, "difficulties?select=id,sort_order&order=sort_order.asc", &diffs); err != nil {
		return nil, err
	}
	var topics []struct {
		ID   int64  `json:"id"`
		Name string `json:"name"`
	}
	if err := b.lobbyGet(ctx, "topics?select=id,name&order=id.asc", &topics); err != nil {
		return nil, err
	}
	var subs []struct {
		ID      int64  `json:"id"`
		TopicID int64  `json:"topic_id"`
		Name    string `json:"name"`
	}
	if err := b.lobbyGet(ctx, "subtopics?select=id,topic_id,name&order=id.asc", &subs); err != nil {
		return nil, err
	}
	type row struct {
		ID           int64        `json:"id"`
		Kind         string       `json:"kind"`
		Text         string       `json:"text"`
		DifficultyID int          `json:"difficulty_id"`
		Explanation  *string      `json:"explanation"`
		Correct      *string      `json:"correct_answer"`
		Wrong1       *string      `json:"wrong_answer_1"`
		Wrong2       *string      `json:"wrong_answer_2"`
		Wrong3       *string      `json:"wrong_answer_3"`
		Answer       *json.Number `json:"answer"`
		TopicIDs     []int64      `json:"topic_ids"`
		SubtopicIDs  []int64      `json:"subtopic_ids"`
	}
	// Сначала читаем только id (за раз Supabase отдаёт не больше 1000 строк), затем
	// полные строки небольшими пачками: так каждый ответ укладывается в лимит соединения.
	var ids []int64
	for last := int64(0); ; {
		var page []struct {
			ID int64 `json:"id"`
		}
		path := fmt.Sprintf("editor_questions?select=id&is_active=eq.true&id=gt.%d&order=id.asc&limit=1000", last)
		if err := b.lobbyGet(ctx, path, &page); err != nil {
			return nil, err
		}
		if len(page) == 0 {
			break
		}
		for _, r := range page {
			ids = append(ids, r.ID)
		}
		last = page[len(page)-1].ID
		if len(page) < 1000 {
			break
		}
	}
	// Полные строки читаем небольшими пачками и параллельно: каждая пачка — отдельное
	// соединение, а суммарное время ожидания заметно меньше последовательного чтения.
	cols := "id,kind,text,difficulty_id,explanation,correct_answer," +
		"wrong_answer_1,wrong_answer_2,wrong_answer_3,answer,topic_ids,subtopic_ids"
	chunks := make([][]int64, 0, (len(ids)+maxQuestionPage-1)/maxQuestionPage)
	for start := 0; start < len(ids); start += maxQuestionPage {
		end := min(start+maxQuestionPage, len(ids))
		chunks = append(chunks, ids[start:end])
	}
	pages := make([][]row, len(chunks))
	err := parallelLobbyReads(ctx, len(chunks), func(ctx context.Context, i int) error {
		chunk := chunks[i]
		parts := make([]string, len(chunk))
		for j, id := range chunk {
			parts[j] = strconv.FormatInt(id, 10)
		}
		path := fmt.Sprintf("editor_questions?select=%s&id=in.(%s)&is_active=eq.true&order=id.asc&limit=%d",
			cols, strings.Join(parts, ","), len(chunk))
		return b.lobbyGet(ctx, path, &pages[i])
	})
	if err != nil {
		return nil, err
	}
	var rows []row
	for i := range pages {
		rows = append(rows, pages[i]...)
	}

	easiest := 0
	if len(diffs) > 0 {
		easiest = diffs[0].ID
	}
	topicOf := map[int64]int64{}
	index := map[int64]int{}
	for _, t := range topics {
		index[t.ID] = len(c.Topics)
		c.Topics = append(c.Topics, catalogTopic{ID: t.ID, Name: t.Name, Subtopics: []catalogSubtopic{}})
	}
	for _, s := range subs {
		topicOf[s.ID] = s.TopicID
		if i, ok := index[s.TopicID]; ok {
			c.Topics[i].Subtopics = append(c.Topics[i].Subtopics, catalogSubtopic{ID: s.ID, Name: s.Name})
		}
	}
	str := func(p *string) string {
		if p == nil {
			return ""
		}
		return strings.TrimSpace(*p)
	}
	for _, r := range rows {
		q := catalogQuestion{ID: r.ID, Kind: r.Kind, Hard: r.DifficultyID != easiest, Text: r.Text, Explanation: str(r.Explanation)}
		switch r.Kind {
		case "choice":
			q.Correct = str(r.Correct)
			q.Wrong = []string{str(r.Wrong1), str(r.Wrong2), str(r.Wrong3)}
			if q.Correct == "" || slices.Contains(q.Wrong, "") {
				continue
			}
		case "number":
			if r.Answer == nil {
				continue
			}
			v, err := strconv.ParseFloat(r.Answer.String(), 64)
			if err != nil {
				continue
			}
			q.Answer, q.AnswerText = v, r.Answer.String()
		default:
			continue
		}
		for _, sub := range r.SubtopicIDs {
			for _, id := range rolesBySub[sub] {
				if !slices.Contains(q.SpecialtyIDs, id) {
					q.SpecialtyIDs = append(q.SpecialtyIDs, id)
				}
			}
		}
		for _, t := range r.TopicIDs {
			l := catalogLink{Topic: t, Subtopics: []int64{}}
			for _, s := range r.SubtopicIDs {
				if topicOf[s] == t {
					l.Subtopics = append(l.Subtopics, s)
				}
			}
			q.Links = append(q.Links, l)
		}
		c.Questions = append(c.Questions, q)
	}
	return c, nil
}

func (b teamSupabase) teamHistory(ctx context.Context, userID string) ([]teamHistoryRow, error) {
	// Фильтруем по участнику в JSONB, без загрузки вопросов и ответов.
	member, _ := json.Marshal([]map[string]any{{"user_id": userID}})
	removed, _ := json.Marshal([]map[string]any{{"user_id": userID, "removed": true}})
	path := "team_games?select=id,team_name,team_size,round,distance,rounds_won,updated_at,finished_at," +
		"phase:state->>phase,gather:state->gather,first_success:state->rounds->0->outcome->success," +
		"members:state->members,selection:state->selection&state->members=cs." + url.QueryEscape(string(member)) +
		"&state->members=not.cs." + url.QueryEscape(string(removed))
	var games []teamGame
	if err := b.lobbyGet(ctx, path+"&order=updated_at.desc&limit=20", &games); err != nil {
		return nil, err
	}
	// Даже если все недавние партии ещё идут, нужна последняя завершённая.
	if len(games) == 20 {
		var last []teamGame
		if err := b.lobbyGet(ctx, path+"&status=eq.finished&order=finished_at.desc.nullslast&limit=1", &last); err != nil {
			return nil, err
		}
		games = append(games, last...)
	}
	var rows []teamHistoryRow
	for _, g := range games {
		g.restoreGather()
		if row, ok := g.historyRow(userID); ok {
			rows = append(rows, row)
		}
	}
	return rows, nil
}

func (b teamSupabase) teamAsked(ctx context.Context, userID string) (map[int64]bool, error) {
	// question_ids включает будущие раунды и пропущенные пристрелки.
	// Читаем все партии участника, независимо от названия команды и лимита лобби.
	member, _ := json.Marshal([]map[string]string{{"user_id": userID}})
	filter := "&state->members=cs." + url.QueryEscape(string(member))
	base := "team_games?select=id" + filter + "&order=id.asc&limit=50"
	asked := make(map[int64]bool)
	var ids []string
	for path := base; ; {
		var games []struct {
			ID string `json:"id"`
		}
		if err := b.lobbyGet(ctx, path, &games); err != nil {
			return nil, err
		}
		for _, g := range games {
			ids = append(ids, g.ID)
		}
		if len(games) < 50 {
			break
		}
		path = base + "&id=gt." + url.QueryEscape(games[len(games)-1].ID)
	}
	// Каждая партия с раундами занимает ~10 КБ, поэтому читаем их по одной.
	var mu sync.Mutex
	err := parallelLobbyReads(ctx, len(ids), func(ctx context.Context, i int) error {
		var rows []struct {
			ID     string       `json:"id"`
			Round  int          `json:"round"`
			Phase  string       `json:"phase"`
			Rounds []*teamRound `json:"rounds"`
		}
		path := "team_games?select=id,round,phase:state->>phase,rounds:state->rounds&id=eq." + url.QueryEscape(ids[i])
		if err := b.lobbyGet(ctx, path, &rows); err != nil {
			return err
		}
		mu.Lock()
		defer mu.Unlock()
		for _, row := range rows {
			g := teamGame{ID: row.ID, Round: row.Round, Phase: row.Phase, Rounds: row.Rounds}
			g.markAsked(asked)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return asked, nil
}

func (b teamSupabase) teamSave(ctx context.Context, rec teamRecord) error {
	body, err := json.Marshal(rec)
	if err != nil {
		return err
	}
	_, err = b.s.request(ctx, http.MethodPost, "team_games", body, "resolution=merge-duplicates,return=minimal")
	return storeErr(err)
}

func (b teamSupabase) teamLoad(ctx context.Context, id string) (json.RawMessage, error) {
	var rows []struct {
		State json.RawMessage `json:"state"`
	}
	if err := b.teamGet(ctx, "team_games?select=state&id=eq."+url.QueryEscape(id), &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return rows[0].State, nil
}

func (b teamSupabase) teamBoard(ctx context.Context, allGames bool) ([]teamBoardRow, error) {
	const pageSize = 50
	base := "team_games?select=id,team_name,created_by,distance,members_count,rounds_won,round,status,updated_at&limit=" + strconv.Itoa(pageSize)
	var rows []teamBoardRow
	for allGames || len(rows) < 200 {
		// В самой игре нужны только рекорды. Для суммы в лобби читаем все
		// партии по неизменному ID, даже если во время чтения меняются метры.
		path := base + "&order=id.asc"
		if !allGames {
			path = fmt.Sprintf("%s&order=distance.desc,id.asc&offset=%d", base, len(rows))
		} else if len(rows) > 0 {
			path += "&id=gt." + url.QueryEscape(rows[len(rows)-1].ID)
		}
		var page []teamBoardRow
		if err := b.teamGet(ctx, path, &page); err != nil {
			return nil, err
		}
		rows = append(rows, page...)
		if len(page) < pageSize {
			break
		}
	}
	return rows, nil
}

type miniGameScore struct {
	Name     string `json:"name"`
	TeamName string `json:"team_name"`
	Started  int    `json:"started"`
	Won      int    `json:"won"`
	Me       bool   `json:"me"`
}

// Берём по одной зачётной попытке за открытие курса, отдавая приоритет победе.
// Вторая внутренняя связь оставляет только создателей партий. Первый участник
// последней созданной партии — сам тимлид, даже если позже он играл как гость.
func (b teamSupabase) miniGameBoard(ctx context.Context, viewer string) ([]miniGameScore, error) {
	const query = "course_completions?select=user_id,course_code,attempts:course_game_attempts!inner(completed_at)," +
		"lead:users!inner(games:team_games!inner(team_name,name:state->members->0->>name))" +
		"&attempts.practice=eq.false&attempts.order=completed_at.desc.nullslast&attempts.limit=1" +
		"&lead.games.order=created_at.desc,id.desc&lead.games.limit=1&order=id.asc"
	const pageSize = 50
	type progress struct {
		score miniGameScore
		games map[string]bool
	}
	byUser := make(map[string]*progress)
	for offset := 0; ; offset += pageSize {
		var page []struct {
			UserID   string `json:"user_id"`
			Code     string `json:"course_code"`
			Attempts []struct {
				CompletedAt *string `json:"completed_at"`
			} `json:"attempts"`
			Lead struct {
				Games []struct {
					Name     string `json:"name"`
					TeamName string `json:"team_name"`
				} `json:"games"`
			} `json:"lead"`
		}
		if err := b.teamGet(ctx, fmt.Sprintf("%s&limit=%d&offset=%d", query, pageSize, offset), &page); err != nil {
			return nil, err
		}
		for _, row := range page {
			if len(row.Attempts) == 0 || len(row.Lead.Games) == 0 {
				continue
			}
			p := byUser[row.UserID]
			if p == nil {
				g := row.Lead.Games[0]
				p = &progress{
					score: miniGameScore{Name: g.Name, TeamName: g.TeamName, Me: row.UserID == viewer},
					games: make(map[string]bool),
				}
				byUser[row.UserID] = p
			}
			// Победа сохраняется и при повторном открытии курса из другого раздела.
			p.games[row.Code] = p.games[row.Code] || row.Attempts[0].CompletedAt != nil
		}
		if len(page) < pageSize {
			break
		}
	}
	rows := make([]miniGameScore, 0, len(byUser))
	for _, p := range byUser {
		p.score.Started = len(p.games)
		for _, won := range p.games {
			if won {
				p.score.Won++
			}
		}
		rows = append(rows, p.score)
	}
	return rows, nil
}
