package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"
)

func TestGatherDebrief(t *testing.T) {
	for _, tc := range []struct {
		name              string
		correct, gathered bool
	}{
		{"ошибка", false, true},
		{"опоздание", true, false},
		{"оба", false, false},
		{"вовремя", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a, store := newTeamTestApp()
			g, rng, start := adHocGame(t)
			g.ID = newGameID()
			lead := g.Members[0]
			lead.UserID = "user-test-lead"
			g.CreatedBy = lead.UserID
			a.team.games[g.ID] = g
			option := g.round().Questions[0].Correct
			if !tc.correct {
				option = (option + 1) % 4
			}
			now := start.Add(time.Hour)
			a.team.now = func() time.Time { return now }
			mustAct(t, g, lead, teamAction{Type: "answer", Option: option}, now, rng)
			deadline := now.Add(24 * time.Hour)
			now = deadline.Add(-time.Second)
			if tc.gathered {
				for _, id := range []string{"u2", "u3", "u4"} {
					if _, err := a.team.join(context.Background(), g.ID, teamUser{ID: id}, id); err != nil {
						t.Fatal(err)
					}
				}
			}
			a.team.seen(g, lead, now)
			g.touch(now)
			check := func(failed bool) {
				t.Helper()
				rows, _ := a.team.history(context.Background(), lead.UserID)
				if len(rows) != 1 || rows[0].FailedRound != failed || rows[0].FinishedAt != nil {
					t.Fatalf("разбор в лобби: %+v", rows)
				}
			}
			check(!tc.correct)
			a.team.flush(context.Background())
			a.team = newTeamHub(store)
			a.team.now = func() time.Time { return now }
			now = deadline
			check(!tc.correct || !tc.gathered)
			req := httptest.NewRequest("GET", "/api/team/games/"+g.ID+"/history", nil)
			req.Header.Set("X-Device-Id", "test-lead")
			w := httptest.NewRecorder()
			a.routes().ServeHTTP(w, req)
			var history []historyView
			if err := json.Unmarshal(w.Body.Bytes(), &history); err != nil || len(history) != 1 || history[0].Success != tc.correct || history[0].GatherFailed == tc.gathered {
				t.Fatalf("история после перезапуска: %d %s", w.Code, w.Body.String())
			}
			stored := a.team.games[g.ID]
			if stored.onlineCount(now) != 0 {
				t.Fatal("разбор изменил присутствие")
			}
			if !tc.gathered {
				for _, id := range []string{"u2", "u3", "u4"} {
					stored.addMember(id, id, now)
				}
				a.team.seen(stored, stored.Members[0], now)
				mustAct(t, stored, stored.Members[0], teamAction{Type: "start_stage"}, now, rng)
				if !stored.roundHistory(now)[0].GatherFailed {
					t.Fatal("поздний сбор затёр опоздание")
				}
			}
		})
	}
}
