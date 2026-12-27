package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMiniGameBoard(t *testing.T) {
	const path = "/api/team/mini-games"
	a, _ := newTeamTestApp()
	h := a.routes()
	if code, _ := do(t, h, "GET", path, "noplay-device", ""); code != http.StatusForbidden {
		t.Fatalf("без права играть: %d", code)
	}
	if code, data := do(t, h, "GET", path, "device-empty", ""); code != 200 || len(data["leaders"].([]any)) != 0 {
		t.Fatalf("пустая таблица: %d %v", code, data)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/rest/v1/rpc/user_auto_login" {
			w.Write([]byte(`[{"user_id":"lead1","user_privileges":[{"code":"play"}]}]`))
			return
		}
		q := r.URL.Query()
		if r.URL.Path != "/rest/v1/course_completions" || !strings.Contains(q.Get("select"), "games:team_games!inner(") ||
			q.Get("attempts.practice") != "eq.false" || q.Get("attempts.order") != "completed_at.desc.nullslast" ||
			q.Get("attempts.limit") != "1" || q.Get("lead.games.order") != "created_at.desc,id.desc" || q.Get("lead.games.limit") != "1" {
			t.Errorf("запрос к базе: %v", q)
		}
		row := func(user, code string, won bool) map[string]any {
			var completed any
			if won {
				completed = "2026-12-26T12:00:00Z"
			}
			return map[string]any{
				"user_id": user, "course_code": code,
				"attempts": []any{map[string]any{"completed_at": completed}},
				"lead":     map[string]any{"games": []any{map[string]string{"name": "Ира", "team_name": "Север"}}},
			}
		}
		switch q.Get("offset") {
		case "0":
			page := []any{row("lead1", "T1", true)}
			for len(page) < 50 {
				page = append(page, row("lead1", "T2", false))
			}
			json.NewEncoder(w).Encode(page)
		case "50":
			json.NewEncoder(w).Encode([]any{
				row("lead1", "T1", false), row("lead1", "T2", true), row("lead2", "T1", false),
				json.RawMessage(`{"user_id":"guest","course_code":"T3","lead":{"games":[]},"attempts":[{"completed_at":null}]}`),
				json.RawMessage(`{"user_id":"lead1","course_code":"T4","lead":{"games":[{}]},"attempts":[]}`),
			})
		default:
			t.Errorf("неожиданная страница: %v", q)
		}
	}))
	defer srv.Close()
	s, _ := newSupabase(srv.URL, "key")
	a.team = newTeamHub(teamSupabase{s})
	code, data := do(t, h, "GET", path, "device-viewer", "")
	if code != 200 || len(data["leaders"].([]any)) != 2 {
		t.Fatalf("список тимлидов: %d %v", code, data)
	}
	seen := map[bool]bool{}
	for _, v := range data["leaders"].([]any) {
		r := v.(map[string]any)
		me := r["me"].(bool)
		seen[me] = true
		if len(r) != 5 || r["name"] != "Ира" || r["team_name"] != "Север" ||
			me && (r["started"] != 2.0 || r["won"] != 2.0) ||
			!me && (r["started"] != 1.0 || r["won"] != 0.0) {
			t.Fatalf("результат: %v", r)
		}
	}
	if len(seen) != 2 {
		t.Fatal("собственный результат не выделен")
	}
}
