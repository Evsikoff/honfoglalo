package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type voiceService struct {
	url, key, secret string
}

func voiceFromEnv() *voiceService {
	s := &voiceService{os.Getenv("LIVEKIT_URL"), os.Getenv("LIVEKIT_API_KEY"), os.Getenv("LIVEKIT_API_SECRET")}
	u, err := url.Parse(s.url)
	if err != nil || u.Scheme != "wss" || u.Hostname() == "" || u.User != nil ||
		u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") || s.key == "" || s.secret == "" {
		log.Print("Голосовой чат отключён. Проверьте LIVEKIT_URL (wss://…), LIVEKIT_API_KEY и LIVEKIT_API_SECRET")
		return nil
	}
	s.url = "wss://" + u.Host
	return s
}

// Не передаём секрет ссылки на игру в LiveKit.
func voiceRoom(id string) string {
	return fmt.Sprintf("banquiz-%x", sha256.Sum256([]byte(id)))
}

// JWT HS256 для LiveKit. Права участника и служебные права выдаём раздельно.
func (s *voiceService) token(identity, name string, grants map[string]any) string {
	now := time.Now()
	claims := map[string]any{
		"iss": s.key, "iat": now.Unix(), "nbf": now.Add(-5 * time.Second).Unix(),
		"exp": now.Add(2 * time.Minute).Unix(), "video": grants,
	}
	if identity != "" {
		claims["sub"], claims["name"] = identity, name
	}
	body, _ := json.Marshal(claims)
	encode := base64.RawURLEncoding.EncodeToString
	data := encode([]byte(`{"alg":"HS256","typ":"JWT"}`)) + "." + encode(body)
	mac := hmac.New(sha256.New, []byte(s.secret))
	mac.Write([]byte(data))
	return data + "." + encode(mac.Sum(nil))
}

func (a *app) teamVoice(w http.ResponseWriter, r *http.Request) {
	u, ok := a.teamPlayer(w, r)
	if !ok {
		return
	}
	g, err := a.team.game(r.Context(), r.PathValue("id"))
	if err != nil {
		writeTeamError(w, "voice", err)
		return
	}
	a.team.mu.Lock()
	m := g.memberByUser(u.ID)
	if m == nil || m.Removed || g.Phase == phaseFinished || (g.adHocRound() && g.Phase == phaseTask) {
		a.team.mu.Unlock()
		writeError(w, http.StatusForbidden, "Голосовой чат недоступен")
		return
	}
	id, member, name := g.ID, m.ID, m.Name
	a.team.mu.Unlock()
	if a.voice == nil {
		writeJSON(w, http.StatusOK, map[string]bool{"enabled": false})
		return
	}
	token := a.voice.token(strconv.Itoa(member), name, map[string]any{
		"room": voiceRoom(id), "roomJoin": true, "canSubscribe": true,
		"canPublish": true, "canPublishSources": []string{"microphone"}, "canPublishData": false,
	})
	writeJSON(w, http.StatusOK, map[string]any{"enabled": true, "url": a.voice.url, "token": token})
}

// Вызов RoomService выполняется вне блокировки игры. Нулевой номер означает финал партии.
func (s *voiceService) disconnect(id string, member int) {
	room := voiceRoom(id)
	body := map[string]string{"room": room}
	grants := map[string]any{"roomCreate": true}
	method := "DeleteRoom"
	if member != 0 {
		method = "RemoveParticipant"
		body["identity"] = strconv.Itoa(member)
		grants = map[string]any{"roomAdmin": true, "room": room}
	}
	payload, _ := json.Marshal(body)
	endpoint := "https://" + strings.TrimPrefix(s.url, "wss://") + "/twirp/livekit.RoomService/" + method
	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		log.Printf("LiveKit %s: некорректный адрес", method)
		return
	}
	req.Header.Set("Authorization", "Bearer "+s.token("", "", grants))
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		log.Printf("LiveKit %s: %v", method, err)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNotFound {
		log.Printf("LiveKit %s: %s", method, resp.Status)
	}
}
