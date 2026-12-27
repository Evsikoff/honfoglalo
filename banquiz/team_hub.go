package main

// Партии командной игры живут в памяти сервера, а после каждой перемены (не чаще раза в
// секунду) сохраняются в banquiz.team_games: оттуда их можно поднять после перезапуска, там же
// таблица рекордов и вопросы из прошлых игр участника. Нет таблицы (не выполнен
// sql/010_team_games.sql) — игра всё равно идёт, только в памяти.
//
// Игроки узнают о переменах длинным опросом: запрос с номером версии ждёт до 25 секунд, пока
// партия не изменится. Пока запрос ждёт или был меньше teamOnlineWindow назад, игрок «в игре».

import (
	"cmp"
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
	CreatedBy    string    `json:"created_by"`
	Distance     float64   `json:"distance"`
	MembersCount int       `json:"members_count"`
	RoundsWon    int       `json:"rounds_won"`
	Round        int       `json:"round"`
	Status       string    `json:"status"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// teamBackend — то, что игре нужно от базы (в тестах подменяется).
type teamBackend interface {
	teamHistory(ctx context.Context, userID string) ([]teamHistoryRow, error)
	teamLogin(ctx context.Context, device string) (teamUser, error)
	teamNumberSeconds(ctx context.Context) (int64, error)
	teamCatalog(ctx context.Context) (*teamCatalog, error)
	teamAsked(ctx context.Context, userID string) (map[int64]bool, error)
	teamSave(ctx context.Context, rec teamRecord) error
	teamLoad(ctx context.Context, id string) (json.RawMessage, error) // nil — такой партии нет
	teamBoard(ctx context.Context, allGames bool) ([]teamBoardRow, error)
	miniGameBoard(ctx context.Context, viewer string) ([]miniGameScore, error)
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
	TeamName   string `json:"team_name"`
	TeamSize   int    `json:"team_size"`
	PlayerName string `json:"player_name"`
	teamSelection
}

func (h *teamHub) numberSeconds(ctx context.Context) int64 {
	seconds, err := h.backend.teamNumberSeconds(ctx)
	if err != nil {
		log.Printf("team: timer.number_sec: %v, используем %d с", err, defaultNumberSeconds)
		return defaultNumberSeconds
	}
	return seconds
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
	sel := in.teamSelection
	if sel.SpecialtyIDs != nil || (len(sel.TopicIDs) == 0 && len(sel.SubtopicIDs) == 0) {
		if len(sel.SpecialtyIDs) != in.TeamSize {
			return "", invalid("Укажите по одной специальности для каждого участника")
		}
		for _, id := range sel.SpecialtyIDs {
			if !slices.ContainsFunc(cat.Specialties, func(sp catalogSpecialty) bool { return sp.ID == id }) {
				return "", invalid("Неизвестная специальность. Обновите страницу")
			}
		}
		sel = teamSelection{SpecialtyIDs: sel.SpecialtyIDs}
	}
	asked, err := h.storedAsked(ctx, u.ID)
	if err != nil {
		return "", err
	}
	// Читаем отдельно от кэша каталога и до блокировки остальных партий.
	var seconds int64
	if len(sel.SpecialtyIDs) > 0 {
		seconds = h.numberSeconds(ctx)
	}
	now := h.now()
	h.mu.Lock()
	defer h.mu.Unlock()
	// Два одновременных запуска одним игроком не должны пропустить
	// первый вопрос соседней партии между проверкой и созданием.
	h.addAskedLocked(u.ID, asked)
	rounds, poolSize, err := drawDeck(cat, sel, asked, h.rng)
	if err != nil {
		return "", err
	}
	g := newTeamGame(newGameID(), team, in.TeamSize, u, player, sel, rounds, poolSize, len(cat.Questions), now, h.rng)
	g.NumberSeconds = seconds
	h.games[g.ID] = g
	return g.ID, nil
}

func (h *teamHub) storedAsked(ctx context.Context, userID string) (map[int64]bool, error) {
	var asked map[int64]bool
	if !h.storeOff.Load() {
		var err error
		asked, err = h.backend.teamAsked(ctx, userID)
		switch {
		case errors.Is(err, errTeamStoreMissing):
			h.noStore()
		case err != nil:
			return nil, err
		}
	}
	if asked == nil {
		asked = make(map[int64]bool)
	}
	return asked, nil
}

func (h *teamHub) asked(ctx context.Context, userID string) (map[int64]bool, error) {
	asked, err := h.storedAsked(ctx, userID)
	if err != nil {
		return nil, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.addAskedLocked(userID, asked)
	return asked, nil
}

// История создателя включает его участие в чужих партиях. Заданные вопросы
// только накапливаются, поэтому объединяем снимки из базы и памяти по ID вопроса.
func (h *teamHub) addAskedLocked(userID string, asked map[int64]bool) {
	for _, g := range h.games {
		if g.memberByUser(userID) != nil {
			g.markAsked(asked)
		}
	}
}

// В истории есть секретные ссылки. Строку видит только участник этой партии.
type teamHistoryRow struct {
	ID           string     `json:"id"`
	TeamName     string     `json:"team_name"`
	TeamSize     int        `json:"team_size"`
	PlayerName   string     `json:"player_name"`
	SpecialtyIDs []int64    `json:"specialty_ids,omitempty"`
	Round        int        `json:"round"`
	Distance     float64    `json:"distance"`
	UpdatedAt    time.Time  `json:"updated_at"`
	FinishedAt   *time.Time `json:"finished_at,omitempty"`
	FailedRound  bool       `json:"failed_round,omitempty"`
	GatherUntil  *time.Time `json:"gather_until,omitempty"`
}

func (g *teamGame) historyRow(userID string) (teamHistoryRow, bool) {
	m := g.memberByUser(userID)
	if m == nil || m.Removed {
		return teamHistoryRow{}, false
	}
	var finished *time.Time
	if g.Phase == phaseFinished {
		finished = g.FinishedAt
		if finished == nil {
			updated := g.UpdatedAt
			finished = &updated
		}
	}
	var until *time.Time
	if g.Gather != nil && !g.Gather.OnTime {
		until = &g.Gather.Deadline
	}
	return teamHistoryRow{
		ID: g.ID, TeamName: g.TeamName, TeamSize: g.TeamSize, PlayerName: m.Name,
		SpecialtyIDs: g.Selection.SpecialtyIDs, Round: g.Round, Distance: g.Distance,
		UpdatedAt: g.UpdatedAt, FinishedAt: finished,
		FailedRound: g.hasFailedRound(),
		GatherUntil: until,
	}, true
}

// Объединяем сохранённые партии и ещё не записанные изменения из памяти.
func (h *teamHub) history(ctx context.Context, userID string) ([]teamHistoryRow, *teamHistoryRow) {
	byID := map[string]teamHistoryRow{}
	if !h.storeOff.Load() {
		rows, err := h.backend.teamHistory(ctx, userID)
		if errors.Is(err, errTeamStoreMissing) {
			h.noStore()
		} else if err != nil {
			log.Printf("team: история игр: %v", err)
		}
		for _, row := range rows {
			byID[row.ID] = row
		}
	}
	h.mu.Lock()
	for id, g := range h.games {
		if row, ok := g.historyRow(userID); ok {
			byID[id] = row
		} else {
			delete(byID, id)
		}
	}
	h.mu.Unlock()
	rows := make([]teamHistoryRow, 0, len(byID))
	var last *teamHistoryRow
	now := h.now()
	for _, row := range byID {
		if row.GatherUntil != nil && !now.Before(*row.GatherUntil) {
			row.FailedRound = true
		}
		rows = append(rows, row)
		if row.FinishedAt != nil && (last == nil || row.FinishedAt.After(*last.FinishedAt)) {
			last = &row
		}
	}
	slices.SortFunc(rows, func(a, b teamHistoryRow) int { return b.UpdatedAt.Compare(a.UpdatedAt) })
	return rows[:min(len(rows), 20)], last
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
	// Старая партия без сохранённого лимита: уже идущий отсчёт не меняем.
	if loaded.adHocRound() && loaded.NumberSeconds == 0 && (loaded.Phase == phaseTask || loaded.Phase == phaseGather) {
		loaded.NumberSeconds = h.numberSeconds(ctx)
		loaded.dirty = true
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if g := h.games[id]; g != nil { // пока читали, партию уже подняли
		return g, nil
	}
	h.games[id] = &loaded
	h.armAdHoc(&loaded)
	return &loaded, nil
}

// seen отмечает, что игрок заходил; вызывается под h.mu.
func (h *teamHub) seen(g *teamGame, m *teamMember, now time.Time) {
	g.lastSeen = now
	if m == nil || m.Removed {
		return
	}
	m.lastSeen = now
	g.checkGather(now)
	if !m.online {
		m.online = true
		if g.adHocRound() && g.Phase == phaseGather {
			m.Avatar = h.rng.IntN(10000)
			m.Ready = false
			g.dirty = true
		}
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
	g.expireAdHoc(h.now())
	if !wait && m != nil && m.online && !m.Removed && g.adHocRound() && g.Phase == phaseGather {
		// Вход по ссылке (включая перезагрузку), а не фоновый опрос.
		m.Avatar = h.rng.IntN(10000)
		g.touch(h.now())
	}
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
	// За время ожидания пользователь мог присоединиться в другом запросе.
	v := g.view(g.memberByUser(u.ID), h.now())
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
	g.expireAdHoc(now)
	m, err := g.join(u, name, now)
	if err != nil {
		return teamView{}, err
	}
	m.lastSeen, m.online = now, true
	if g.adHocRound() {
		m.Avatar, m.Ready = h.rng.IntN(10000), false
	}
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
	g.expireAdHoc(now)
	h.seen(g, m, now)
	if err := g.act(m, a, now, h.rng); err != nil {
		return teamView{}, err
	}
	g.touch(now)
	if g.Phase == phaseCalibration {
		h.armAdHoc(g)
	}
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
	Games     int     `json:"games"`
}

type teamTotalEntry struct {
	Place        int     `json:"place"`
	TeamName     string  `json:"team_name"`
	Distance     float64 `json:"distance"`
	BestDistance float64 `json:"best_distance"`
	Games        int     `json:"games"`
}

type teamRankings struct {
	Teams  []teamBoardEntry `json:"teams"`
	Totals []teamTotalEntry `json:"totals,omitempty"`
}

// board — как далеко докатили ком команды: законченные партии и недавние незаконченные.
// Своя партия есть в ответе всегда, даже если она ниже первых limit мест.
func (h *teamHub) board(ctx context.Context, current string, limit int) (teamRankings, error) {
	lobby := current == ""
	rows := map[string]teamBoardRow{}
	if !h.storeOff.Load() {
		dbRows, err := h.backend.teamBoard(ctx, lobby)
		switch {
		case errors.Is(err, errTeamStoreMissing):
			h.noStore()
		case err != nil:
			return teamRankings{}, err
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
	type boardGroup struct {
		best    teamBoardRow
		total   float64
		games   int
		current bool
	}
	groups := map[string]*boardGroup{}
	var list []*boardGroup
	for _, r := range rows {
		if r.Status != phaseFinished && r.ID != current && now.Sub(r.UpdatedAt) >= teamBoardRecent {
			continue
		}
		key := boardGroupKey(r)
		g := groups[key]
		if g == nil {
			g = &boardGroup{best: r}
			groups[key] = g
			list = append(list, g)
		} else if betterBoardRow(r, g.best) {
			g.best = r
		}
		g.games++
		g.total = round1(g.total + r.Distance)
		if r.ID == current {
			g.current = true
		}
	}
	slices.SortFunc(list, func(a, b *boardGroup) int {
		switch {
		case betterBoardRow(a.best, b.best):
			return -1
		case betterBoardRow(b.best, a.best):
			return 1
		}
		return 0
	})
	out := teamRankings{Teams: []teamBoardEntry{}}
	for i, g := range list {
		if i >= limit && !g.current {
			continue
		}
		r := g.best
		out.Teams = append(out.Teams, teamBoardEntry{
			Place: i + 1, TeamName: r.TeamName, Distance: r.Distance, Members: r.MembersCount,
			RoundsWon: r.RoundsWon, Round: r.Round, Finished: r.Status == phaseFinished,
			Current: g.current, Games: g.games,
		})
	}
	if lobby {
		// Сортируем все команды до отсечения топа. При равной сумме
		// сохраняем порядок первого рейтинга (сначала лучший рекорд).
		slices.SortStableFunc(list, func(a, b *boardGroup) int {
			return cmp.Compare(b.total, a.total)
		})
		for i, g := range list[:min(len(list), limit)] {
			out.Totals = append(out.Totals, teamTotalEntry{
				Place: i + 1, TeamName: g.best.TeamName, Distance: g.total,
				BestDistance: g.best.Distance, Games: g.games,
			})
		}
	}
	return out, nil
}

// boardGroupKey склеивает партии одной команды: то же название и тот же создатель.
// Без создателя партия остаётся отдельной строкой.
func boardGroupKey(r teamBoardRow) string {
	if r.CreatedBy == "" {
		return "id:" + r.ID
	}
	return teamKey(r.TeamName) + "\x00" + r.CreatedBy
}

func betterBoardRow(a, b teamBoardRow) bool {
	switch {
	case a.Distance != b.Distance:
		return a.Distance > b.Distance
	case a.RoundsWon != b.RoundsWon:
		return a.RoundsWon > b.RoundsWon
	case !a.UpdatedAt.Equal(b.UpdatedAt):
		return a.UpdatedAt.Before(b.UpdatedAt)
	}
	return a.ID < b.ID
}

func (g *teamGame) status() string {
	if g.Phase == phaseFinished {
		return phaseFinished
	}
	return "playing"
}

func (g *teamGame) boardRow() teamBoardRow {
	return teamBoardRow{
		ID: g.ID, TeamName: g.TeamName, CreatedBy: g.CreatedBy, Distance: g.Distance, MembersCount: len(g.active()),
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
		// Без базы оставляем на разбор сутки после окончания срока сбора.
		if off && g.Gather != nil && !g.Gather.OnTime && now.Before(g.Gather.Deadline.Add(teamEvictNoStore)) {
			continue
		}
		if (!g.dirty || off) && now.Sub(g.lastSeen) > after {
			delete(h.games, id)
		}
	}
}
