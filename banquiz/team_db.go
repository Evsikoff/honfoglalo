package main

// Данные командной игры в Supabase. Вопросы и темы читаются из таблиц и представления
// editor_questions напрямую (секретным ключом сервера), партии пишутся в banquiz.team_games
// (sql/010_team_games.sql). Право «Играть» проверяет user_auto_login.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
)

type teamSupabase struct{ s *supabase }

// teamGet читает строки таблицы или представления. Если таблицы team_games нет, возвращает
// errTeamStoreMissing.
func (b teamSupabase) teamGet(ctx context.Context, path string, rows any) error {
	data, err := b.s.request(ctx, http.MethodGet, path, nil, "")
	if err != nil {
		return storeErr(err)
	}
	if err := json.Unmarshal(data, rows); err != nil {
		return fmt.Errorf("неожиданный ответ базы: %.300s", data)
	}
	return nil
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
	var rows []struct {
		Value string `json:"value"`
	}
	if err := b.teamGet(ctx, "config?select=value&key=eq.timer.number_sec", &rows); err != nil {
		return 0, err
	}
	if len(rows) != 1 {
		return 0, errors.New("настройка не найдена")
	}
	seconds, err := strconv.ParseInt(strings.TrimSpace(rows[0].Value), 10, 64)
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
	if err := b.teamGet(ctx, "specialties?select=id,code,name,subtopic_specialties(subtopic_id)&order=id.asc", &roles); err != nil {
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
	if err := b.teamGet(ctx, "difficulties?select=id,sort_order&order=sort_order.asc", &diffs); err != nil {
		return nil, err
	}
	var topics []struct {
		ID   int64  `json:"id"`
		Name string `json:"name"`
	}
	if err := b.teamGet(ctx, "topics?select=id,name&order=id.asc", &topics); err != nil {
		return nil, err
	}
	var subs []struct {
		ID      int64  `json:"id"`
		TopicID int64  `json:"topic_id"`
		Name    string `json:"name"`
	}
	if err := b.teamGet(ctx, "subtopics?select=id,topic_id,name&order=id.asc", &subs); err != nil {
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
	// за один запрос Supabase отдаёт не больше 1000 строк: читаем по 500 до пустого ответа
	var rows []row
	for last := int64(0); ; {
		var page []row
		path := fmt.Sprintf("editor_questions?select=id,kind,text,difficulty_id,explanation,correct_answer,"+
			"wrong_answer_1,wrong_answer_2,wrong_answer_3,answer,topic_ids,subtopic_ids"+
			"&is_active=eq.true&id=gt.%d&order=id.asc&limit=500", last)
		if err := b.teamGet(ctx, path, &page); err != nil {
			return nil, err
		}
		if len(page) == 0 {
			break
		}
		rows = append(rows, page...)
		last = page[len(page)-1].ID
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
	if err := b.teamGet(ctx, path+"&order=updated_at.desc&limit=20", &games); err != nil {
		return nil, err
	}
	// Даже если все недавние партии ещё идут, нужна последняя завершённая.
	if len(games) == 20 {
		var last []teamGame
		if err := b.teamGet(ctx, path+"&status=eq.finished&order=finished_at.desc.nullslast&limit=1", &last); err != nil {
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
	base := "team_games?select=id,round,phase:state->>phase,rounds:state->rounds&state->members=cs." +
		url.QueryEscape(string(member)) + "&order=id.asc&limit=50"
	asked := make(map[int64]bool)
	for path := base; ; {
		var games []teamGame
		if err := b.teamGet(ctx, path, &games); err != nil {
			return nil, err
		}
		for i := range games {
			games[i].markAsked(asked)
		}
		if len(games) < 50 {
			return asked, nil
		}
		path = base + "&id=gt." + url.QueryEscape(games[len(games)-1].ID)
	}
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

func (b teamSupabase) teamBoard(ctx context.Context) ([]teamBoardRow, error) {
	var rows []teamBoardRow
	err := b.teamGet(ctx, "team_games?select=id,team_name,created_by,distance,members_count,rounds_won,round,status,updated_at"+
		"&order=distance.desc&limit=200", &rows)
	return rows, err
}
