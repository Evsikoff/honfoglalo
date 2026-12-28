package main

import (
	"bytes"
	"compress/zlib"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"log"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"time"
)

// voiceService выдаёт RTC-токены Agora (AccessToken2, версия «007»).
// Канал Agora возникает при входе первого участника и исчезает, когда все выходят,
// поэтому создавать и удалять комнаты на сервере не нужно.
type voiceService struct {
	appID, cert string
}

// App ID и App Certificate — по 32 hex-символа из Agora Console.
var agoraKeyRe = regexp.MustCompile(`^[0-9a-fA-F]{32}$`)

func voiceFromEnv() *voiceService {
	id, cert := os.Getenv("AGORA_APP_ID"), os.Getenv("AGORA_APP_CERTIFICATE")
	if !agoraKeyRe.MatchString(id) || !agoraKeyRe.MatchString(cert) {
		log.Print("Голосовой чат отключён. Проверьте AGORA_APP_ID и AGORA_APP_CERTIFICATE (по 32 hex-символа из Agora Console)")
		return nil
	}
	return &voiceService{appID: id, cert: cert}
}

// voiceRoom — имя канала. Выводится из секретной ссылки партии и не длиннее 64 байт,
// чтобы уместиться в ограничение Agora на имя канала.
func voiceRoom(id string) string {
	sum := sha256.Sum256([]byte(id))
	return "banquiz-" + hex.EncodeToString(sum[:16])
}

// Токен и привилегии действуют час. Клиент продлевает токен до истечения,
// поэтому длинная партия не теряет голос.
const voiceTTL = 60 * 60

// Привилегии RTC-сервиса AccessToken2 (коды из официального набора AgoraDynamicKey).
const (
	agoraJoinChannel       uint16 = 1
	agoraPublishAudio      uint16 = 2
	agoraPublishVideo      uint16 = 3
	agoraPublishDataStream uint16 = 4
)

// hmacSHA256 — HMAC-SHA256 поверх байтов.
func hmacSHA256(key, msg []byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write(msg)
	return m.Sum(nil)
}

// agoraU32 — uint32 в little-endian (как в эталонном AccessToken2).
func agoraU32(v uint32) []byte {
	b := make([]byte, 4)
	binary.LittleEndian.PutUint32(b, v)
	return b
}

// agoraPut16 дописывает uint16 little-endian.
func agoraPut16(buf *bytes.Buffer, v uint16) {
	var b [2]byte
	binary.LittleEndian.PutUint16(b[:], v)
	buf.Write(b[:])
}

// agoraPutBytes дописывает длину (uint16 LE) и сами байты.
func agoraPutBytes(buf *bytes.Buffer, b []byte) {
	agoraPut16(buf, uint16(len(b)))
	buf.Write(b)
}

// agoraPutString — то же для строки.
func agoraPutString(buf *bytes.Buffer, s string) {
	agoraPutBytes(buf, []byte(s))
}

// token строит RTC-токен AccessToken2 для участника. Формат: бинарная упаковка
// подписываемых данных → HMAC-SHA256 → zlib → base64, с префиксом «007».
func (s *voiceService) token(channel string, uid uint32) string {
	issueTs := uint32(time.Now().Unix())
	expire := uint32(voiceTTL)

	// salt — случайное число из диапазона (1, 99999999), как в эталонной реализации.
	var saltBuf [4]byte
	rand.Read(saltBuf[:])
	salt := binary.LittleEndian.Uint32(saltBuf[:])%99999999 + 1

	signing := hmacSHA256(agoraU32(issueTs), []byte(s.cert))
	signing = hmacSHA256(agoraU32(salt), signing)

	var info bytes.Buffer
	agoraPutString(&info, s.appID)
	info.Write(agoraU32(issueTs))
	info.Write(agoraU32(expire))
	info.Write(agoraU32(salt))
	agoraPut16(&info, 1) // один сервис
	// RTC-сервис: тип, привилегии (по возрастанию кода), канал и uid.
	agoraPut16(&info, 1) // тип RTC
	agoraPut16(&info, 4) // четыре привилегии
	for _, k := range []uint16{agoraJoinChannel, agoraPublishAudio, agoraPublishVideo, agoraPublishDataStream} {
		agoraPut16(&info, k)
		info.Write(agoraU32(expire))
	}
	agoraPutString(&info, channel)
	agoraPutString(&info, strconv.FormatUint(uint64(uid), 10))

	signature := hmacSHA256(signing, info.Bytes())

	var content bytes.Buffer
	agoraPutBytes(&content, signature)
	content.Write(info.Bytes())

	var deflated bytes.Buffer
	zw := zlib.NewWriter(&deflated)
	zw.Write(content.Bytes())
	zw.Close()

	return "007" + base64.StdEncoding.EncodeToString(deflated.Bytes())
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
	id, member := g.ID, m.ID
	members := map[string]string{}
	for _, mm := range g.Members {
		if !mm.Removed {
			members[strconv.Itoa(mm.ID)] = mm.Name
		}
	}
	a.team.mu.Unlock()
	if a.voice == nil {
		writeJSON(w, http.StatusOK, map[string]bool{"enabled": false})
		return
	}
	// Участник получает uid, равный его номеру в партии — тот же, что data-voice-id
	// на карточке игрока, поэтому подсветка говорящего сходится без пересчёта.
	channel := voiceRoom(id)
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled": true,
		"app_id":  a.voice.appID,
		"channel": channel,
		"uid":     member,
		"members": members,
		"token":   a.voice.token(channel, uint32(member)),
	})
}
