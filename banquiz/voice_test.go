package main

import (
	"bytes"
	"compress/zlib"
	"crypto/hmac"
	"encoding/base64"
	"encoding/binary"
	"io"
	"strconv"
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
	a.voice = &voiceService{"0123456789abcdef0123456789abcdef", "fedcba9876543210fedcba9876543210"}
	request("device-stranger", 403)
	request("noplay-device-1", 403)
	for _, phase := range []string{phaseGather, phaseCalibration, phaseResult, phaseTask} {
		g.Phase = phase
		if phase == phaseTask {
			g.Round = 2
		}
		out := request("device-guest", 200)
		if out["enabled"] != true || out["app_id"] != a.voice.appID {
			t.Fatal("нет параметров подключения")
		}
		if out["channel"] != voiceRoom(g.ID) || out["uid"] != float64(m.ID) {
			t.Fatal("неверный канал или uid")
		}
		names := out["members"].(map[string]any)
		if names[strconv.Itoa(m.ID)] != m.Name {
			t.Fatal("нет имени участника")
		}
		claims := parseAgoraToken(t, out["token"].(string))
		if claims.appID != a.voice.appID || claims.channel != voiceRoom(g.ID) || claims.uid != strconv.Itoa(m.ID) {
			t.Fatal("неверные данные токена")
		}
		if claims.expire != voiceTTL {
			t.Fatal("неверный срок токена")
		}
		if int64(claims.issueTs) > time.Now().Unix()+2 || int64(claims.issueTs) < time.Now().Unix()-60 {
			t.Fatal("некорректное время выпуска токена")
		}
		if !claims.signatureOK(a.voice.cert) {
			t.Fatal("подпись токена не сходится")
		}
	}
	m.Removed = true
	request("device-guest", 403)
	g.Phase = phaseFinished
	request("device-captain", 403)
}

// agoraClaims — распакованные данные токена AccessToken2.
type agoraClaims struct {
	appID, channel, uid string
	issueTs             uint32
	expire              uint32
	salt                uint32
	signature           []byte
	signingInfo         []byte
}

func (c agoraClaims) signatureOK(cert string) bool {
	signing := hmacSHA256(agoraU32(c.issueTs), []byte(cert))
	signing = hmacSHA256(agoraU32(c.salt), signing)
	return hmac.Equal(c.signature, hmacSHA256(signing, c.signingInfo))
}

// parseAgoraToken разбирает токен «007» и сверяет его структуру.
func parseAgoraToken(t *testing.T, token string) agoraClaims {
	t.Helper()
	if !strings.HasPrefix(token, "007") {
		t.Fatal("токен должен начинаться с 007")
	}
	raw, err := base64.StdEncoding.DecodeString(token[3:])
	if err != nil {
		t.Fatalf("токен не base64: %v", err)
	}
	zr, err := zlib.NewReader(bytes.NewReader(raw))
	if err != nil {
		t.Fatalf("токен не zlib: %v", err)
	}
	content, err := io.ReadAll(zr)
	if err != nil {
		t.Fatalf("распаковка токена: %v", err)
	}
	r := &tokenReader{content}
	var c agoraClaims
	c.signature = r.bytes()
	c.signingInfo = r.rest()
	r = &tokenReader{c.signingInfo}
	c.appID = r.string()
	c.issueTs = r.u32()
	c.expire = r.u32()
	c.salt = r.u32()
	if r.u16() != 1 {
		t.Fatal("ожидался один сервис")
	}
	if r.u16() != 1 {
		t.Fatal("ожидался RTC-сервис")
	}
	if n := r.u16(); n != 4 {
		t.Fatal("ожидалось четыре привилегии")
	}
	for i := 0; i < 4; i++ {
		r.u16() // код привилегии
		r.u32() // срок
	}
	c.channel = r.string()
	c.uid = r.string()
	return c
}

type tokenReader struct{ b []byte }

func (r *tokenReader) u16() uint16 {
	v := binary.LittleEndian.Uint16(r.b[:2])
	r.b = r.b[2:]
	return v
}

func (r *tokenReader) u32() uint32 {
	v := binary.LittleEndian.Uint32(r.b[:4])
	r.b = r.b[4:]
	return v
}

func (r *tokenReader) bytes() []byte {
	n := int(r.u16())
	v := r.b[:n]
	r.b = r.b[n:]
	return v
}

func (r *tokenReader) string() string { return string(r.bytes()) }

func (r *tokenReader) rest() []byte { return r.b }
