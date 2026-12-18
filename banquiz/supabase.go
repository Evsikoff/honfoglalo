package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// supabase вызывает функции схемы banquiz через REST API Supabase (PostgREST):
// POST {SUPABASE_URL}/rest/v1/rpc/<функция> с аргументами в JSON.
// Для этого схема banquiz должна быть в списке Exposed schemas (настройки Data API).
type supabase struct {
	base   string // https://<проект>.supabase.co/rest/v1
	key    string // service_role (секретный) ключ
	schema string
	client *http.Client
}

func newSupabase(url, key string) (*supabase, error) {
	if url == "" || key == "" {
		return nil, errors.New("не заданы SUPABASE_URL и SUPABASE_SERVICE_KEY")
	}
	base := strings.TrimRight(url, "/")
	if !strings.HasSuffix(base, "/rest/v1") {
		base += "/rest/v1"
	}
	return &supabase{base: base, key: key, schema: "banquiz", client: &http.Client{Timeout: 15 * time.Second}}, nil
}

// dbError — ошибка, которую вернула база: код SQLSTATE и текст (у наших функций он для людей).
type dbError struct {
	Code    string  `json:"code"`
	Message string  `json:"message"`
	Details *string `json:"details"`
	Hint    *string `json:"hint"`
	Status  int     `json:"-"`
}

func (e *dbError) Error() string {
	return fmt.Sprintf("база: %s (%s, HTTP %d)", e.Message, e.Code, e.Status)
}

// isJWT: старые ключи Supabase (anon, service_role) — это JWT, их передают и в apikey, и в
// Authorization. Новые секретные ключи (sb_secret_...) — не JWT: только в apikey.
func isJWT(key string) bool {
	return strings.HasPrefix(key, "eyJ") && strings.Count(key, ".") == 2
}

// rpc вызывает функцию и возвращает её ответ как есть (JSON-массив строк результата).
func (s *supabase) rpc(ctx context.Context, fn string, args any) (json.RawMessage, error) {
	body, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	return s.request(ctx, http.MethodPost, "rpc/"+fn, body, "")
}

// request отправляет запрос к REST API. path — «rpc/<функция>» или «<таблица>?<условия>»,
// prefer — заголовок Prefer (пусто — без него). Ответ может быть пустым (Prefer: return=minimal).
func (s *supabase) request(ctx context.Context, method, path string, body []byte, prefer string) (json.RawMessage, error) {
	name, _, _ := strings.Cut(path, "?") // для текста ошибок
	req, err := http.NewRequestWithContext(ctx, method, s.base+"/"+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if prefer != "" {
		req.Header.Set("Prefer", prefer)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Profile", s.schema)
	req.Header.Set("Accept-Profile", s.schema)
	req.Header.Set("apikey", s.key)
	if isJWT(s.key) {
		req.Header.Set("Authorization", "Bearer "+s.key)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("supabase %s: %w", name, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 32<<20))
	if err != nil {
		return nil, fmt.Errorf("supabase %s: %w", name, err)
	}
	if resp.StatusCode >= 300 {
		var e dbError
		if json.Unmarshal(data, &e) == nil && e.Code != "" {
			e.Status = resp.StatusCode
			return nil, &e
		}
		return nil, fmt.Errorf("supabase %s: HTTP %d: %.300s", name, resp.StatusCode, data)
	}
	return data, nil
}
