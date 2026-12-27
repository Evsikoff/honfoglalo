package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestMyAwards(t *testing.T) {
	a, _ := newTeamTestApp()
	calls := 0
	a.db = &fakeDB{reply: func(fn string, args map[string]any) (json.RawMessage, error) {
		calls++
		if fn != "my_awards" || len(args) != 1 || args["p_user_id"] != "user-device-lead" {
			t.Fatalf("ожидался только ID текущего пользователя: %s %v", fn, args)
		}
		return json.RawMessage(`[{"code":"contact","progress":1,"target":1,"awarded_at":"2026-12-27T00:00:00Z"}]`), nil
	}}
	h := a.routes()
	const path = "/api/team/awards?user_id=other"
	for _, tt := range []struct {
		method, device string
		status         int
	}{
		{"GET", "", http.StatusUnauthorized},
		{"GET", "noplay-123", http.StatusForbidden},
		{"POST", "device-lead", http.StatusNotFound},
	} {
		if status, _ := do(t, h, tt.method, path, tt.device, ""); status != tt.status || calls != 0 {
			t.Fatalf("%s %s: %d, обращений к базе %d", tt.method, tt.device, status, calls)
		}
	}
	req := httptest.NewRequest("GET", path, nil)
	req.Header.Set("X-Device-Id", "device-lead")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	var rows []struct{ Code string }
	if rec.Code != 200 || calls != 1 || rec.Header().Get("Cache-Control") != "no-store" ||
		json.Unmarshal(rec.Body.Bytes(), &rows) != nil || len(rows) != 1 || rows[0].Code != "contact" {
		t.Fatalf("ответ: %d %s", rec.Code, rec.Body.String())
	}
}
