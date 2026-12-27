package main

// Запросы командной игры «iTeam Lead» (правила — team.go, партии — team_hub.go):
//
//	GET  /api/team/catalog                    → специальности, вопросы без текстов и история игрока
//	POST /api/team/games          новая игра  → {id}
//	GET  /api/team/games/{id}?v=N             → партия глазами игрока; с v ждёт перемен до 25 секунд
//	POST /api/team/games/{id}/join {name}     → партия: игрок в команде
//	POST /api/team/games/{id}/act  действие   → партия после действия
//	GET  /api/team/leaderboard?game={id}      → как далеко докатили ком команды
//	GET  /api/team/mini-games                → результаты тимлидов в мини-играх
//	GET  /api/team/awards                    → вымпелы и прогресс текущего игрока
//
// ID устройства — в заголовке X-Device-Id, как у остальных запросов; нужна привилегия «Играть».

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"
)

func (a *app) teamRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/team/catalog", a.teamCatalog)
	mux.HandleFunc("POST /api/team/games", a.teamCreate)
	mux.HandleFunc("GET /api/team/games/{id}", a.teamState)
	mux.HandleFunc("GET /api/team/games/{id}/history", a.teamRoundHistory)
	mux.HandleFunc("POST /api/team/games/{id}/join", a.teamJoin)
	mux.HandleFunc("POST /api/team/games/{id}/act", a.teamAct)
	mux.HandleFunc("POST /api/team/games/{id}/voice", a.teamVoice)
	mux.HandleFunc("GET /api/team/leaderboard", a.teamBoard)
	mux.HandleFunc("GET /api/team/mini-games", a.miniGameBoard)
	mux.HandleFunc("GET /api/team/awards", a.myAwards)
}

func (a *app) myAwards(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	data, err := a.db.rpc(r.Context(), "my_awards", map[string]any{"p_user_id": u.ID})
	if err != nil {
		var de *dbError
		if errors.As(err, &de) && de.Code == "PGRST202" {
			writeError(w, http.StatusServiceUnavailable, "Награды пока не подключены. Для их активации нужен скрипт 014_awards.sql.")
			return
		}
		writeTeamError(w, "my_awards", err)
		return
	}
	writeJSON(w, http.StatusOK, data)
}

// teamPlayer проверяет устройство и право «Играть»; при ошибке сам отвечает клиенту.
func (a *app) teamPlayer(w http.ResponseWriter, r *http.Request) (teamUser, bool) {
	if a.team == nil {
		writeError(w, http.StatusServiceUnavailable, "Игра не настроена на сервере")
		return teamUser{}, false
	}
	dev, ok := deviceID(w, r)
	if !ok {
		return teamUser{}, false
	}
	u, err := a.team.user(r.Context(), dev)
	if err != nil {
		writeTeamError(w, "user_auto_login", err)
		return teamUser{}, false
	}
	if !u.CanPlay {
		writeError(w, http.StatusForbidden, "Нет права «Играть»")
		return teamUser{}, false
	}
	return u, true
}

func writeTeamError(w http.ResponseWriter, what string, err error) {
	var te *teamError
	switch {
	case errors.As(err, &te):
		writeError(w, te.status, te.msg)
	case errors.Is(err, errGameNotFound):
		writeError(w, http.StatusNotFound, "Игра не найдена. Проверьте ссылку")
	case errors.Is(err, context.Canceled):
	default:
		writeDBError(w, what, err)
	}
}

type catalogQuestionView struct {
	Asked        bool          `json:"asked,omitempty"`
	SpecialtyIDs []int64       `json:"specialty_ids,omitempty"`
	ID           int64         `json:"id"`
	Kind         string        `json:"kind"`
	Hard         bool          `json:"hard,omitempty"`
	Links        []catalogLink `json:"links"`
}

func (a *app) teamCatalog(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	c, err := a.team.catalog(r.Context())
	if err != nil {
		writeTeamError(w, "team catalog", err)
		return
	}
	asked, err := a.team.asked(r.Context(), u.ID)
	if err != nil {
		writeTeamError(w, "team asked", err)
		return
	}
	qs := make([]catalogQuestionView, 0, len(c.Questions))
	for _, q := range c.Questions {
		links := q.Links
		if links == nil {
			links = []catalogLink{}
		}
		qs = append(qs, catalogQuestionView{ID: q.ID, Kind: q.Kind, Hard: q.Hard, Links: links, SpecialtyIDs: q.SpecialtyIDs, Asked: asked[q.ID]})
	}
	topics := c.Topics
	if topics == nil {
		topics = []catalogTopic{}
	}
	games, last := a.team.history(r.Context(), u.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"specialties": c.Specialties,
		"games":       games,
		"last_team":   last,
		"topics":      topics,
		"questions":   qs,
		"need": map[string]int{
			"choice": teamNeedChoice, "easy": teamNeedEasy, "hard": teamNeedHard, "number": teamNeedNumber,
		},
		"min_size": teamMinSize,
		"max_size": teamMaxSize,
		"limits":   map[string]int{"team_name": teamNameMax, "player_name": playerNameMax},
	})
}

func (a *app) teamCreate(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	var in teamCreateInput
	if !readJSON(w, r, &in) {
		return
	}
	id, err := a.team.create(r.Context(), u, in)
	if err != nil {
		writeTeamError(w, "team create", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"id": id})
}

// Просмотр разбора из лобби не должен отмечать игрока как вошедшего в команду.
func (a *app) teamRoundHistory(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	g, err := a.team.game(r.Context(), r.PathValue("id"))
	if err != nil {
		writeTeamError(w, "team history", err)
		return
	}
	a.team.mu.Lock()
	if m := g.memberByUser(u.ID); m == nil || m.Removed {
		a.team.mu.Unlock()
		writeTeamError(w, "team history", errGameNotFound)
		return
	}
	history := g.roundHistory(a.team.now())
	a.team.mu.Unlock()
	writeJSON(w, http.StatusOK, history)
}

func (a *app) teamState(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	since, err := strconv.ParseInt(r.URL.Query().Get("v"), 10, 64)
	wait := err == nil
	v, err := a.team.state(r.Context(), r.PathValue("id"), u, since, wait)
	if err != nil {
		writeTeamError(w, "team state", err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (a *app) teamJoin(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	var in struct {
		Name string `json:"name"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	v, err := a.team.join(r.Context(), r.PathValue("id"), u, in.Name)
	if err != nil {
		writeTeamError(w, "team join", err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (a *app) teamAct(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	var in teamAction
	if !readJSON(w, r, &in) {
		return
	}
	v, err := a.team.act(r.Context(), r.PathValue("id"), u, in)
	if err != nil {
		writeTeamError(w, "team act", err)
		return
	}
	if a.voice != nil {
		if in.Type == "remove" {
			go a.voice.disconnect(v.ID, in.Member)
		} else if v.Phase == phaseFinished && in.Type == "next" {
			go a.voice.disconnect(v.ID, 0)
		}
	}
	writeJSON(w, http.StatusOK, v)
}

func (a *app) teamBoard(w http.ResponseWriter, r *http.Request) {
	if _, ok := a.teamPlayer(w, r); !ok {
		return
	}
	rankings, err := a.team.board(r.Context(), r.URL.Query().Get("game"), 20)
	if err != nil {
		log.Printf("team board: %v", err)
		writeTeamError(w, "team board", err)
		return
	}
	writeJSON(w, http.StatusOK, rankings)
}

func (a *app) miniGameBoard(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	rows, err := a.team.backend.miniGameBoard(r.Context(), u.ID)
	if err != nil {
		writeTeamError(w, "mini-game board", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"leaders": rows})
}
