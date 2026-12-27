package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestLobbyRetry(t *testing.T) {
	for _, tt := range []struct {
		name        string
		status      int
		body        string
		wantCalls   int32
		wantSuccess bool
	}{
		{"proxy", 502, "Bad Gateway", 2, true},
		{"broken JSON", 200, `[{"id":`, 2, true},
		{"rate limit", 429, `{"code":"busy"}`, 2, true},
		{"offline", 503, "service unavailable", 2, false},
		{"denied", 403, `{"code":"42501"}`, 1, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			var calls atomic.Int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if calls.Add(1) == 1 || !tt.wantSuccess {
					w.WriteHeader(tt.status)
					w.Write([]byte(tt.body))
					return
				}
				w.Write([]byte(`[42]`))
			}))
			defer srv.Close()
			s, _ := newSupabase(srv.URL, "key")
			var rows []int
			err := (teamSupabase{s}).lobbyGet(context.Background(), "topics", &rows)
			if (err == nil) != tt.wantSuccess || calls.Load() != tt.wantCalls ||
				tt.wantSuccess && (len(rows) != 1 || rows[0] != 42) {
				t.Fatalf("запросов %d, ответ %v, ошибка %v", calls.Load(), rows, err)
			}
		})
	}
}

func TestParallelLobbyReadsStopOnFailure(t *testing.T) {
	var calls atomic.Int32
	failed := errors.New("page failed")
	err := parallelLobbyReads(context.Background(), 100, func(ctx context.Context, i int) error {
		calls.Add(1)
		if i == 0 {
			return failed
		}
		<-ctx.Done()
		return ctx.Err()
	})
	if !errors.Is(err, failed) || calls.Load() > 4 {
		t.Fatalf("прочитано %d страниц, ошибка %v", calls.Load(), err)
	}
}
