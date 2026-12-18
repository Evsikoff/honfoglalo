package main

// Партии командной игры живут в памяти сервера, а после каждой перемены (не чаще раза в
// секунду) сохраняются в banquiz.team_games: оттуда их можно поднять после перезапуска, там же
// таблица рекордов и вопросы, которые команде уже задавали. Нет таблицы (не выполнен
// sql/010_team_games.sql) — игра всё равно идёт, только в памяти.
//
// Игроки узнают о переменах длинным опросом: запрос с номером версии ждёт до 25 секунд, пока
// партия не изменится. Пока запрос ждёт или был меньше teamOnlineWindow назад, игрок «в игре».

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	mrand "math/rand/v2"
	"regexp"
	"slices"
	"sync"
	"sync/atomic"
	"time"
)

type teamUser struct {
	ID      string
	CanPlay bool
}

// teamRecord — строка banquiz.team_games.
type teamRecord struct {
	ID           string          `json:"id"`
	TeamName     string          `json:"team_name"`
	TeamKey      string          `json:"team_key"`
	TeamSize     int             `json:"team_size"`
	CreatedBy    string          `json:"created_by"`
	Status       string          `json:"status"`
	Round        int             `json:"round"`
	Distance     float64         `json:"distance"`
	MembersCount int             `json:"members_count"`
	RoundsWon    int             `json:"rounds_won"`
	QuestionIDs  []int64         `json:"question_ids"`
	State        json.RawMessage `json:"state"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
	FinishedAt   *time.Time      `json:"finished_at"`
}

// teamBoardRow — строка таблицы рекордов.
type teamBoardRow struct {
	ID           string    `json:"id"`
	TeamName     string    `json:"team_name"`
	Distance     float64   `json:"distance"`
	MembersCount int       `json:"members_count"`
	RoundsWon    int       `json:"rounds_won"`
	Round        int       `json:"round"`
	Status       string    `json:"status"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// teamBackend — то, что игре нужно от базы (в тестах подменяется).
type teamBackend interface {
	teamLogin(ctx context.Context, device string) (teamUser, error)
	teamCatalog(ctx context.Context) (*teamCatalog, error)
	teamAsked(ctx context.Context, key string) ([]int64, error)
	teamSave(ctx context.Context, rec teamRecord) error
	teamLoad(ctx context.Context, id string) (json.RawMessage, error) // nil — такой партии нет
	teamBoard(ctx context.Context) ([]teamBoardRow, error)
}

var (
	errTeamStoreMissing = errors.New("в базе нет таблицы banquiz.team_games: выполните sql/010_team_games.sql")
	errGameNotFound     = errors.New("игра не найдена")
)

const (
	teamPollWait     = 25 * time.Second
	teamCatalogTTL   = 30 * time.Second
	teamUserTTL      = 10 * time.Minute
	teamEvictAfter   = 3 * time.Hour  // партию, в которую давно никто не заходил, держим только в базе
	teamEvictNoStore = 24 * time.Hour // а если базы для партий нет — дольше
	teamBoardRecent  = 3 * time.Hour  // незаконченные партии в рекордах — только недавние
)

var gameIDRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type cachedUser struct {
	user teamUser
	at   time.Time
}

type teamHub struct {
	backend teamBackend
	now     func() time.Time

	mu    sync.Mutex // всё состояние партий
	games map[string]*teamGame
	rng   *mrand.Rand

	usersMu sync.Mutex
	users   map[string]cachedUser // ID устройства → пользователь

	catMu sync.Mutex
	cat   *teamCatalog
	catAt time.Time

	storeOff    atomic.Bool // таблицы team_games нет
	storeWarned atomic.Bool
}

func newTeamHub(backend teamBackend) *teamHub {
	var seed [16]byte
	rand.Read(seed[:])
	s1 := uint64(0)
	s2 := uint64(0)
	for i := range 8 {
		s1 = s1<<8 | uint64(seed[i])
		s2 = s2<<8 | uint64(seed[8+i])
	}
	return &teamHub{
		backend: backend,
		now:     time.Now,
		games:   map[string]*teamGame{},
		rng:     mrand.New(mrand.NewPCG(s1, s2)),
		users:   map[string]cachedUser{},
	}
}

// newGameID — случайный UUID: он же секрет ссылки на игру, поэтому только из crypto/rand.
func newGameID() string {
	var b [16]byte
	rand.Read(b[:])
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// user находит пользователя по ID устройства (через user_auto_login) и помнит его 10 минут.
func (h *teamHub) user(ctx context.Context, device string) (teamUser, error) {
	h.usersMu.Lock()
	c, ok := h.users[device]
	h.usersMu.Unlock()
	if ok && h.now().Sub(c.at) < teamUserTTL {
		return c.user, nil
	}
	u, err := h.backend.teamLogin(ctx, device)
	if err != nil {
		return teamUser{}, err
	}
	h.usersMu.Lock()
	if len(h.users) > 10000 {
		clear(h.users)
	}
	h.users[device] = cachedUser{u, h.now()}
	h.usersMu.Unlock()
	return u, nil
}

// catalog — вопросы и темы; перечитываются не чаще раза в 30 секунд.
func (h *teamHub) catalog(ctx context.Context) (*teamCatalog, error) {
	h.catMu.Lock()
	defer h.catMu.Unlock()
	if h.cat != nil && h.now().Sub(h.catAt) < teamCatalogTTL {
		return h.cat, nil
	}
	c, err := h.backend.teamCatalog(ctx)
	if err != nil {
		return nil, err
	}
	h.cat, h.catAt = c, h.now()
	return c, nil
}

type teamCreateInput struct {
	TeamName    string  `json:"team_name"`
	TeamSize    int     `json:"team_size"`
	PlayerName  string  `json:"player_name"`
	TopicIDs    []int64 `json:"topic_ids"`
	SubtopicIDs []int64 `json:"subtopic_ids"`
}

func (h *teamHub) create(ctx context.Context, u teamUser, in teamCreateInput) (string, error) {
	team, err := cleanName(in.TeamName, teamNameMax, "название команды")
	if err != nil {
		return "", err
	}
	player, err := cleanName(in.PlayerName, playerNameMax, "ваше имя")
	if err != nil {
		return "", err
	}
	if in.TeamSize < teamMinSize || in.TeamSize > teamMaxSize {
		return "", invalid("В команде должно быть от %d до %d человек", teamMinSize, teamMaxSize)
	}
	cat, err := h.catalog(ctx)
	if err != nil {
		return "", err
	}
	asked := map[int64]bool{}
	if !h.storeOff.Load() {
		ids, err := h.backend.teamAsked(ctx, teamKey(team))
		switch {
		case errors.Is(err, errTeamStoreMissing):
			h.noStore()
		case err != nil:
			log.Printf("team: прошлые вопросы команды: %v", err) // не страшно: вопросы могут повториться
		}
		for _, id := range ids {
			asked[id] = true
		}
	}
	sel := teamSelection{TopicIDs: nonNil(in.TopicIDs), SubtopicIDs: nonNil(in.SubtopicIDs)}
	now := h.now()
	h.mu.Lock()
	defer h.mu.Unlock()
	rounds, poolSize, err := drawDeck(cat, sel, asked, h.rng)
	if err != nil {
		return "", err
	}
	g := newTeamGame(newGameID(), team, in.TeamSize, u, player, sel, rounds, poolSize, len(cat.Questions), now, h.rng)
	h.games[g.ID] = g
	return g.ID, nil
}

func nonNil(ids []int64) []int64 {
	if ids == nil {
		return []int64{}
	}
	return ids
}

func (h *teamHub) noStore() {
	h.storeOff.Store(true)
	if !h.storeWarned.Swap(true) {
		log.Printf("team: %v. Партии живут только в памяти сервера", errTeamStoreMissing)
	}
}

// game находит партию в памяти, а если её там нет — в базе.
func (h *teamHub) game(ctx context.Context, id string) (*teamGame, error) {
	if !gameIDRe.MatchString(id) {
		return nil, errGameNotFound
	}
	h.mu.Lock()
	g := h.games[id]
	h.mu.Unlock()
	if g != nil {
		return g, nil
	}
	if h.storeOff.Load() {
		return nil, errGameNotFound
	}
	raw, err := h.backend.teamLoad(ctx, id)
	if errors.Is(err, errTeamStoreMissing) {
		h.noStore()
		return nil, errGameNotFound
	}
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, errGameNotFound
	}
	var loaded teamGame
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return nil, fmt.Errorf("партия %s в базе испорчена: %w", id, err)
	}
	if err := loaded.restore(h.now()); err != nil {
		return nil, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if g := h.games[id]; g != nil { // пока читали, партию уже подняли
		return g, nil
	}
	h.games[id] = &loaded
	return &loaded, nil
}

// seen отмечает, что игрок заходил; вызывается под h.mu.
func (h *teamHub) seen(g *teamGame, m *teamMember, now time.Time) {
	g.lastSeen = now
	if m == nil || m.Removed {
		return
	}
	m.lastSeen = now
	if !m.online {
		m.online = true
		g.notify()
	}
}

// notify будит ждущих, не помечая партию несохранённой: так меняется только присутствие.
func (g *teamGame) notify() {
	g.Version++
	if g.changed != nil {
		close(g.changed)
	}
	g.changed = make(chan struct{})
}

// state отдаёт партию глазами игрока. Если since равно текущей версии, ждёт перемен до 25 секунд.
func (h *teamHub) state(ctx context.Context, id string, u teamUser, since int64, wait bool) (teamView, error) {
	g, err := h.game(ctx, id)
	if err != nil {
		return teamView{}, err
	}
	h.mu.Lock()
	m := g.memberByUser(u.ID)
	h.seen(g, m, h.now())
	if wait && g.Version == since {
		ch := g.changed
		if m != nil {
			m.polls++
		}
		h.mu.Unlock()
		timer := time.NewTimer(teamPollWait)
		select {
		case <-ch:
		case <-timer.C:
		case <-ctx.Done():
		}
		timer.Stop()
		h.mu.Lock()
		if m != nil {
			m.polls--
			m.lastSeen = h.now()
		}
	}
	v := g.view(m, h.now())
	h.mu.Unlock()
	return v, ctx.Err()
}

func (h *teamHub) join(ctx context.Context, id string, u teamUser, name string) (teamView, error) {
	name, err := cleanName(name, playerNameMax, "ваше имя")
	if err != nil {
		return teamView{}, err
	}
	g, err := h.game(ctx, id)
	if err != nil {
		return teamView{}, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	m, err := g.join(u, name, now)
	if err != nil {
		return teamView{}, err
	}
	m.lastSeen, m.online = now, true
	g.touch(now)
	return g.view(m, now), nil
}

func (h *teamHub) act(ctx context.Context, id string, u teamUser, a teamAction) (teamView, error) {
	g, err := h.game(ctx, id)
	if err != nil {
		return teamView{}, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	m := g.memberByUser(u.ID)
	h.seen(g, m, now)
	if err := g.act(m, a, now, h.rng); err != nil {
		return teamView{}, err
	}
	g.touch(now)
	return g.view(m, now), nil
}

// teamBoardEntry — строка рекордов для страницы. Идентификатор партии — секрет ссылки,
// поэтому наружу не уходит: своя партия помечена Current.
type teamBoardEntry struct {
	Place     int     `json:"place"`
	TeamName  string  `json:"team_name"`
	Distance  float64 `json:"distance"`
	Members   int     `json:"members"`
	RoundsWon int     `json:"rounds_won"`
	Round     int     `json:"round"`
	Finished  bool    `json:"finished"`
	Current   bool    `json:"current"`
}

// board — как далеко докатили ком команды: законченные партии и недавние незаконченные.
// Своя партия есть в ответе всегда, даже если она ниже первых limit мест.
func (h *teamHub) board(ctx context.Context, current string, limit int) ([]teamBoardEntry, error) {
	rows := map[string]teamBoardRow{}
	if !h.storeOff.Load() {
		dbRows, err := h.backend.teamBoard(ctx)
		switch {
		case errors.Is(err, errTeamStoreMissing):
			h.noStore()
		case err != nil:
			return nil, err
		}
		for _, r := range dbRows {
			rows[r.ID] = r
		}
	}
	h.mu.Lock()
	for _, g := range h.games { // в памяти свежее, чем в базе
		rows[g.ID] = g.boardRow()
	}
	h.mu.Unlock()
	now := h.now()
	var list []teamBoardRow
	for _, r := range rows {
		if r.Status == phaseFinished || r.ID == current || now.Sub(r.UpdatedAt) < teamBoardRecent {
			list = append(list, r)
		}
	}
	slices.SortFunc(list, func(a, b teamBoardRow) int {
		switch {
		case a.Distance != b.Distance:
			if a.Distance > b.Distance {
				return -1
			}
			return 1
		case a.UpdatedAt.Before(b.UpdatedAt):
			return -1
		case b.UpdatedAt.Before(a.UpdatedAt):
			return 1
		}
		return 0
	})
	out := []teamBoardEntry{}
	for i, r := range list {
		if i >= limit && r.ID != current {
			continue
		}
		out = append(out, teamBoardEntry{
			Place: i + 1, TeamName: r.TeamName, Distance: r.Distance, Members: r.MembersCount,
			RoundsWon: r.RoundsWon, Round: r.Round, Finished: r.Status == phaseFinished, Current: r.ID == current,
		})
	}
	return out, nil
}

func (g *teamGame) status() string {
	if g.Phase == phaseFinished {
		return phaseFinished
	}
	return "playing"
}

func (g *teamGame) boardRow() teamBoardRow {
	return teamBoardRow{
		ID: g.ID, TeamName: g.TeamName, Distance: g.Distance, MembersCount: len(g.active()),
		RoundsWon: g.roundsWon(), Round: g.Round, Status: g.status(), UpdatedAt: g.UpdatedAt,
	}
}

func (g *teamGame) record() (teamRecord, error) {
	state, err := json.Marshal(g)
	if err != nil {
		return teamRecord{}, err
	}
	return teamRecord{
		ID: g.ID, TeamName: g.TeamName, TeamKey: teamKey(g.TeamName), TeamSize: g.TeamSize,
		CreatedBy: g.CreatedBy, Status: g.status(), Round: g.Round, Distance: g.Distance,
		MembersCount: len(g.active()), RoundsWon: g.roundsWon(), QuestionIDs: g.questionIDs(),
		State: state, CreatedAt: g.CreatedAt, UpdatedAt: g.UpdatedAt, FinishedAt: g.FinishedAt,
	}, nil
}

// run сохраняет изменённые партии, следит, кто вышел из игры, и выгружает забытые партии.
func (h *teamHub) run(ctx context.Context) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for n := 0; ; n++ {
		select {
		case <-ctx.Done():
			h.flush(context.Background())
			return
		case <-tick.C:
		}
		h.flush(ctx)
		if n%5 == 0 {
			h.presence()
		}
		if n%600 == 0 {
			h.evict()
		}
	}
}

func (h *teamHub) flush(ctx context.Context) {
	if h.storeOff.Load() {
		return
	}
	h.mu.Lock()
	var recs []teamRecord
	for _, g := range h.games {
		if !g.dirty {
			continue
		}
		rec, err := g.record()
		if err != nil {
			log.Printf("team: партия %s: %v", g.ID, err)
			continue
		}
		g.dirty = false
		recs = append(recs, rec)
	}
	h.mu.Unlock()
	for _, rec := range recs {
		err := h.backend.teamSave(ctx, rec)
		if err == nil {
			continue
		}
		if errors.Is(err, errTeamStoreMissing) {
			h.noStore()
			return
		}
		log.Printf("team: сохранение партии %s: %v", rec.ID, err)
		h.mu.Lock()
		if g := h.games[rec.ID]; g != nil {
			g.dirty = true // попробуем в следующий раз
		}
		h.mu.Unlock()
	}
}

// presence сообщает команде, кто вышел из игры (давно не было запросов).
func (h *teamHub) presence() {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	for _, g := range h.games {
		changed := false
		for _, m := range g.Members {
			if m.online && !m.isOnline(now) {
				m.online = false
				changed = true
			}
		}
		if changed {
			g.notify()
		}
	}
}

func (h *teamHub) evict() {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	off := h.storeOff.Load()
	after := teamEvictAfter
	if off {
		after = teamEvictNoStore
	}
	for id, g := range h.games {
		if (!g.dirty || off) && now.Sub(g.lastSeen) > after {
			delete(h.games, id)
		}
	}
}
