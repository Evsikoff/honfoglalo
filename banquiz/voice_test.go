package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestTeamVoice(t *testing.T) {
	a, _ := newTeamTestApp()
	g, _, now := newTestGame(t, 4)
	g.ID, g.AdHoc = newGameID(), true
	g.Members[0].UserID = "user-device-captain"
	m := g.addMember("user-device-guest", "Игрок", now)
	a.team.games[g.ID] = g
	handler := a.routes()
	request := func(device string, want int) map[string]any {
		t.Helper()
		code, out := do(t, handler, "POST", "/api/team/games/"+g.ID+"/voice", device, "")
		if code != want {
			t.Fatalf("voice: %s, %s: got %d want %d", device, g.Phase, code, want)
		}
		return out
	}
	request("device-captain", 403)
	g.Phase = phaseGather
	if request("device-captain", 200)["enabled"] != false {
		t.Fatal("чат без ключей")
	}
	a.voice = &voiceService{"wss://test.livekit.cloud", "public", "test-secret"}
	request("device-stranger", 403)
	request("noplay-device-1", 403)
	for _, phase := range []string{phaseGather, phaseCalibration, phaseResult, phaseTask} {
		g.Phase = phase
		if phase == phaseTask {
			g.Round = 2
		}
		out := request("device-guest", 200)
		if out["enabled"] != true || out["url"] != a.voice.url {
			t.Fatal("нет параметров подключения")
		}
		token := out["token"].(string)
		parts := strings.Split(token, ".")
		if len(parts) != 3 {
			t.Fatal("формат токена")
		}
		mac := hmac.New(sha256.New, []byte(a.voice.secret))
		mac.Write([]byte(parts[0] + "." + parts[1]))
		if parts[2] != base64.RawURLEncoding.EncodeToString(mac.Sum(nil)) {
			t.Fatal("подпись")
		}
		data, err := base64.RawURLEncoding.DecodeString(parts[1])
		var claims map[string]any
		if err != nil || json.Unmarshal(data, &claims) != nil || strings.Contains(string(data), g.ID) {
			t.Fatal("некорректный JWT или раскрыта секретная ссылка")
		}
		grant := claims["video"].(map[string]any)
		sources := grant["canPublishSources"].([]any)
		if claims["sub"] != "2" || claims["name"] != m.Name || claims["iss"] != a.voice.key ||
			claims["exp"].(float64) > float64(time.Now().Add(2*time.Minute).Unix()) ||
			grant["room"] != voiceRoom(g.ID) || grant["roomJoin"] != true || grant["canPublishData"] != false ||
			grant["roomAdmin"] != nil || grant["roomCreate"] != nil || grant["canSubscribe"] != true ||
			grant["canPublish"] != true || len(sources) != 1 || sources[0] != "microphone" {
			t.Fatal("неверные права участника")
		}
	}
	m.Removed = true
	request("device-guest", 403)
	g.Phase = phaseFinished
	request("device-captain", 403)
}
