package main

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
)

func TestGeneralPoolTopics(t *testing.T) {
	c := teamCatalog{Questions: []catalogQuestion{
		{ID: 1, SpecialtyIDs: []int64{7, 8}, Links: []catalogLink{{Topic: 1, Subtopics: []int64{11}}, {Topic: 2}}},
		{ID: 2, SpecialtyIDs: []int64{9}, Links: []catalogLink{{Topic: 1, Subtopics: []int64{12}}}},
		{ID: 3, Links: []catalogLink{{Topic: 2}, {Topic: 3}}},
		{ID: 4, Links: []catalogLink{{Topic: 3}}}, // общие вопросы не расширяют список тем
		{ID: 5, Links: []catalogLink{{Topic: 1}, {Topic: 2}}},
		{ID: 6, Links: []catalogLink{{Topic: 1}, {Topic: 3, Subtopics: []int64{31}}}},
		{ID: 7, Links: []catalogLink{{Topic: 2, Subtopics: []int64{21}}}},
		{ID: 8},
	}}
	for _, tt := range []struct{ roles, want []int64 }{
		{[]int64{7, 7, 8}, []int64{1, 3, 5}},
		{[]int64{7, 9}, []int64{1, 2, 3, 5}},
		{[]int64{9}, []int64{2, 5}},
		{[]int64{10}, nil},
	} {
		var got []int64
		for _, q := range c.generalPool(teamSelection{SpecialtyIDs: tt.roles}, nil) {
			got = append(got, q.ID)
		}
		if !slices.Equal(got, tt.want) {
			t.Errorf("специальности %v: получили %v, нужны %v", tt.roles, got, tt.want)
		}
	}
}

func TestGeneralPoolHistory(t *testing.T) {
	c := testCatalog(16, 0, 7)
	for i := range c.Questions {
		c.Questions[i].Links = []catalogLink{{Topic: 2}}
	}
	// Единственный профильный вопрос уже встречался. Его тема остаётся на шаге 4.
	c.Questions[0].Links[0].Subtopics = []int64{22}
	c.Questions[0].SpecialtyIDs = []int64{7}
	// После исключения профильного вопроса остаётся пара из разных тем.
	c.Questions[0].Links = append(c.Questions[0].Links, catalogLink{Topic: 4})
	c.Questions[1].Links = []catalogLink{{Topic: 4}}
	sel := teamSelection{SpecialtyIDs: []int64{7}}
	for _, tt := range []struct {
		asked map[int64]bool
		want  int
	}{
		{map[int64]bool{1: true, 17: true}, 21}, // ровно 15 + 6, все простые
		{map[int64]bool{1: true, 2: true, 17: true}, 23},
		{map[int64]bool{1: true, 17: true, 18: true}, 23},
	} {
		rounds, size, err := drawDeck(c, sel, tt.asked, rand.New(rand.NewPCG(4, 9)))
		if err != nil || size != tt.want {
			t.Fatalf("история %v: размер %d, ошибка %v", tt.asked, size, err)
		}
		ids := (&teamGame{Rounds: rounds}).questionIDs()
		if slices.Contains(ids, int64(1)) != (size == 23) {
			t.Errorf("отмена исключения не совпала с выбором профильного вопроса: %v", ids)
		}
		slices.Sort(ids)
		if len(slices.Compact(ids)) != 21 || (size == 21 && slices.Contains(ids, int64(17))) {
			t.Errorf("повтор в партии или взят исключённый вопрос: %v", ids)
		}
	}
	// Два числа вне тем команды не могут дополнить оставшиеся пять.
	for i := 16; i < 18; i++ {
		c.Questions[i].Links = []catalogLink{{Topic: 3}}
	}
	if _, _, err := drawDeck(c, sel, nil, rand.New(rand.NewPCG(1, 1))); err == nil {
		t.Fatal("пять подходящих числовых вопросов не должны позволять начать партию")
	}
}

func TestAskedAcrossTeams(t *testing.T) {
	a, be := newTeamTestApp()
	g, _, now := newTestGame(t, 4)
	g.addMember("user-device-guest", "Гость", now)
	g.Round, g.Phase = 3, phaseCalibration
	g.Rounds[0].Outcome = &teamOutcome{Success: false}
	g.Rounds[1].Outcome = &teamOutcome{Success: true}
	g.Rounds[2].Outcome = &teamOutcome{Success: true}
	a.team.games[g.ID] = g
	want := map[int64]bool{}
	for _, r := range g.Rounds[:3] {
		want[r.Questions[0].ID] = true
	}
	want[g.Rounds[1].Calibration.ID] = true
	want[g.Rounds[2].Calibration.ID] = true
	check := func() {
		t.Helper()
		for _, user := range []string{"u1", "user-device-guest", "stranger"} {
			got, err := a.team.asked(context.Background(), user)
			if err != nil || (user == "stranger" && len(got) > 0) || (user != "stranger" && !reflect.DeepEqual(got, want)) {
				t.Fatalf("история %s: %v, ошибка %v", user, got, err)
			}
		}
	}
	check()
	a.team.flush(context.Background())
	a.team = newTeamHub(be)
	check()
	be.cat.Specialties = []catalogSpecialty{{ID: 7}}
	for i := range be.cat.Questions {
		if be.cat.Questions[i].Kind != "number" {
			be.cat.Questions[i].SpecialtyIDs = []int64{7}
		}
	}
	h := a.routes()
	_, lobby := do(t, h, "GET", "/api/team/catalog", "device-guest", "")
	for _, value := range lobby["questions"].([]any) {
		q := value.(map[string]any)
		if (q["asked"] == true) != want[int64(q["id"].(float64))] {
			t.Fatalf("неверная история в лобби: %v", q)
		}
	}
	code, out := do(t, h, "POST", "/api/team/games", "device-guest",
		`{"team_name":"Другая команда","team_size":4,"player_name":"Гость","specialty_ids":[7,7,7,7]}`)
	if code != 200 {
		t.Fatalf("создание: %d %v", code, out)
	}
	game := a.team.games[out["id"].(string)]
	if game.PoolSize != len(be.cat.Questions)-len(want) {
		t.Fatal("история прошлой команды не учтена")
	}
	for _, id := range game.questionIDs() {
		if want[id] {
			t.Fatalf("повтор вопроса %d из игры, где капитан был гостем", id)
		}
	}
}

func TestAskedPagesByMember(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("select") == "id" {
			if q.Get("state->members") != `cs.[{"user_id":"user1"}]` || q.Has("team_key") || q.Get("order") != "id.asc" {
				t.Errorf("фильтр истории: %v", q)
			}
			start, end := 1, 50
			if q.Get("id") != "" {
				if q.Get("id") != "gt.050" {
					t.Errorf("продолжение истории: %v", q)
				}
				start, end = 51, 51
			}
			var rows []map[string]string
			for i := start; i <= end; i++ {
				rows = append(rows, map[string]string{"id": fmt.Sprintf("%03d", i)})
			}
			json.NewEncoder(w).Encode(rows)
			return
		}
		id := strings.TrimPrefix(q.Get("id"), "eq.")
		if !strings.HasPrefix(q.Get("id"), "eq.") {
			t.Errorf("запрос партии: %v", q)
		}
		n, _ := strconv.Atoi(id)
		json.NewEncoder(w).Encode([]teamGame{{
			ID: id, Round: 1, Rounds: []*teamRound{
				{Questions: []teamQuestion{{ID: int64(n)}}},
			},
		}})
	}))
	defer srv.Close()
	s, _ := newSupabase(srv.URL, "key")
	asked, err := (teamSupabase{s}).teamAsked(context.Background(), "user1")
	if err != nil || len(asked) != 51 || !asked[51] {
		t.Fatalf("история после 50 игр: %v, ошибка %v", asked, err)
	}
}
