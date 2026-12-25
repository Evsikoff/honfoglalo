package main

// Командная игра «iTeam Lead»: тимбилдинг с лёгким элементом обучения.
//
// Капитан указывает название команды, её размер (от четырёх), специальности и своё имя.
// Все, кто перейдёт по секретной ссылке на игру, становятся членами команды. Команда проходит
// шесть раундов. За каждый пройденный раунд ком с надписью «Релиз» катится вперёд:
//
//	раунд:      1    2      3      4      5      6
//	откат:      S    S + 1  S + 2  S × 2  S × 3  S × 4
//
// S — меткость команды в пристрелочном вопросе (вопрос с числом), который задаётся всем после
// каждого пройденного раунда: у каждого игрока min(ответ, верное) / max(ответ, верное) × 100
// баллов, S — среднее (от 0 до 100 метров).
//
// «Снежная масса»: каждый член команды налипает на ком новым слоем, и в раундах, где отвечают
// все (2, 4, 5, 6), откат умножается на 1 + 0,1 × (N − 4), где N — сколько людей в команде.
//
// Здесь только правила: состояние партии и что из него видит каждый игрок. Хранение, сеть и
// присутствие игроков — в team_hub.go, запросы — в team_api.go.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	teamRoundsTotal  = 6
	teamMinSize      = 4
	teamMaxSize      = 50
	teamMaxMembers   = 60
	teamNameMax      = 60
	playerNameMax    = 40
	teamOnlineWindow = 40 * time.Second // столько после последнего запроса игрок считается в игре
)

// Сколько вопросов уходит на партию: по одному лёгкому в раундах 1–3, в раундах 4–6 по
// три лёгких и одному сложному; пристрелочных — по одному на раунд.
const (
	teamNeedEasy   = 12
	teamNeedHard   = 3
	teamNeedChoice = teamNeedEasy + teamNeedHard
	teamNeedNumber = teamRoundsTotal
)

const (
	phaseTask        = "task"        // команда выполняет задание раунда
	phaseGather      = "gather"      // Ad-hoc: капитан собирает команду
	phaseCalibration = "calibration" // раунд пройден, все отвечают на пристрелочный вопрос
	phaseResult      = "result"      // итог раунда: насколько откатился ком, правильные ответы
	phaseFinished    = "finished"    // финал (в старых партиях также ошибка в Ad-hoc)
)

var setLabels = []string{"А", "Б", "В", "Г"}

// massRound — раунды, где отвечают все и действует снежная масса.
func massRound(no int) bool { return no == 2 || no == 4 || no == 5 || no == 6 }

// snowMass — множитель отката за размер команды: 4 человека ×1, 8 — ×1,4, 14 — ×2.
func snowMass(members int) float64 {
	return round1(1 + 0.1*float64(max(members, teamMinSize)-teamMinSize))
}

// roundBase — откат за раунд без снежной массы.
func roundBase(no int, s float64) float64 {
	switch no {
	case 1:
		return s
	case 2:
		return s + 1
	case 3:
		return s + 2
	default: // 4, 5, 6
		return s * float64(no-2)
	}
}

// closeness — баллы игрока за пристрелочный вопрос, от 0 до 100: меньшее число делится на
// большее. Ошибка вдвое вверх и вдвое вниз стоит одинаково — 50 баллов. Если знаки разные
// или одно из чисел ноль (а другое нет), ответ мимо: 0.
func closeness(answer, correct float64) float64 {
	if answer == correct {
		return 100
	}
	if answer == 0 || correct == 0 || (answer < 0) != (correct < 0) {
		return 0
	}
	a, c := math.Abs(answer), math.Abs(correct)
	return math.Min(a, c) / math.Max(a, c) * 100
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

// teamError — ошибка, текст которой показываем игроку как есть.
type teamError struct {
	msg    string
	status int
}

func (e *teamError) Error() string { return e.msg }

// invalid — данные не прошли проверку (HTTP 400).
func invalid(format string, a ...any) error { return &teamError{fmt.Sprintf(format, a...), 400} }

// conflict — сейчас так нельзя: раунд уже другой, ответ уже есть и т. п. (HTTP 409).
func conflict(format string, a ...any) error { return &teamError{fmt.Sprintf(format, a...), 409} }

// ---------------------------------------------------------------- состояние партии

// teamQuestion — вопрос, как он попал в партию. Варианты уже перемешаны.
type teamQuestion struct {
	ID          int64    `json:"id"`
	Hard        bool     `json:"hard,omitempty"`
	Text        string   `json:"text"`
	Options     []string `json:"options,omitempty"`
	Correct     int      `json:"correct"`               // номер правильного варианта в Options
	Answer      float64  `json:"answer,omitempty"`      // вопрос с числом: правильное число
	AnswerText  string   `json:"answer_text,omitempty"` // оно же, как записано в базе
	Explanation string   `json:"explanation,omitempty"`
	// Topics — темы и подтемы вопроса, названиями на момент начала партии.
	// В партиях, начатых до появления этого поля, его нет.
	Topics []topicTag `json:"topics,omitempty"`
}

// topicTag — тема вопроса и те его подтемы, что относятся к ней.
type topicTag struct {
	Name      string   `json:"name"`
	Subtopics []string `json:"subtopics,omitempty"`
}

type poolOption struct {
	Q int `json:"q"` // номер вопроса раунда
	O int `json:"o"` // номер варианта в нём
}

// teamRound — раунд: вопросы выбраны при создании партии, остальное заполняется по ходу.
type teamRound struct {
	No          int            `json:"no"`
	Questions   []teamQuestion `json:"questions"`
	Calibration teamQuestion   `json:"calibration"`
	Deadline    *time.Time     `json:"deadline,omitempty"`

	// Раунды 1, 2, 4: участник → выбранный вариант по каждому вопросу (-1 — ещё не ответил).
	Answers map[int][]int `json:"answers,omitempty"`
	FirstBy int           `json:"first_by,omitempty"` // раунд 1: кто ответил за команду

	// Раунд 3: части вопроса раздаются в порядке PartOrder (0 — текст вопроса, 1–4 — варианты).
	// При четверых один игрок получает два варианта, поэтому у участника может быть несколько частей.
	PartOrder []int           `json:"part_order,omitempty"`
	PartOf    map[int]partSet `json:"part_of,omitempty"` // участник → его части
	ClaimBy   int             `json:"claim_by,omitempty"`

	// Раунд 5: наборы вариантов. Набор s — варианты вопроса SetQuestion[s], у него один хранитель.
	SetQuestion []int `json:"set_question,omitempty"`
	SetOwner    []int `json:"set_owner,omitempty"`
	SetPick     []int `json:"set_pick,omitempty"` // выбранный вариант, -1 — ещё нет
	SetPickBy   []int `json:"set_pick_by,omitempty"`

	// Раунд 6: все варианты вперемешку видят Holders. Каждый выбирает сам.
	Holders   []int         `json:"holders,omitempty"`
	Pool      []poolOption  `json:"pool,omitempty"`
	Picks     map[int][]int `json:"picks,omitempty"`     // хранитель → номера в Pool
	Submitted map[int]bool  `json:"submitted,omitempty"` // хранитель отправил четыре варианта
	Selected  []int         `json:"selected,omitempty"`  // старые партии: общий выбор
	SubmitBy  int           `json:"submit_by,omitempty"`

	Estimates map[int]float64 `json:"estimates,omitempty"` // пристрелочный вопрос: участник → число

	Outcome *teamOutcome `json:"outcome,omitempty"`
}

type teamOutcome struct {
	Success    bool        `json:"success"`
	Reason     string      `json:"reason"`
	Calibrated bool        `json:"calibrated,omitempty"` // пристрелка завершена, откат посчитан
	S          float64     `json:"s"`
	Base       float64     `json:"base"`
	Multiplier float64     `json:"multiplier"`
	Members    int         `json:"members"`
	Gained     float64     `json:"gained"`
	Scores     []teamScore `json:"scores,omitempty"`
}

type teamScore struct {
	MemberID int     `json:"member_id"`
	Name     string  `json:"name"`
	Answer   float64 `json:"answer"`
	Points   float64 `json:"points"`
	TimedOut bool    `json:"timed_out,omitempty"`
}

type teamMember struct {
	ID       int       `json:"id"`
	UserID   string    `json:"user_id"`
	Name     string    `json:"name"`
	JoinedAt time.Time `json:"joined_at"`
	Removed  bool      `json:"removed,omitempty"`
	Ready    bool      `json:"ready,omitempty"`
	Avatar   int       `json:"avatar,omitempty"`

	lastSeen time.Time // присутствие не сохраняется: после перезапуска все «не в игре», пока не зайдут
	polls    int       // сколько запросов этого игрока сейчас ждут перемен
	online   bool      // каким его в последний раз видели остальные
}

// На каждого участника приходится один ID специальности. Повторы сохраняют состав.
// Поля тем оставлены для старых партий и клиентов.
type teamSelection struct {
	SpecialtyIDs []int64 `json:"specialty_ids,omitempty"`
	TopicIDs     []int64 `json:"topic_ids,omitempty"`
	SubtopicIDs  []int64 `json:"subtopic_ids,omitempty"`
}

type teamGame struct {
	Gather        *teamGather   `json:"gather,omitempty"`
	NumberSeconds int64         `json:"number_seconds,omitempty"`
	AdHoc         bool          `json:"ad_hoc,omitempty"` // старые партии доигрывают по прежним правилам
	ID            string        `json:"id"`
	TeamName      string        `json:"team_name"`
	TeamSize      int           `json:"team_size"`
	CreatedBy     string        `json:"created_by"`
	CreatedAt     time.Time     `json:"created_at"`
	UpdatedAt     time.Time     `json:"updated_at"`
	FinishedAt    *time.Time    `json:"finished_at,omitempty"`
	Selection     teamSelection `json:"selection"`
	PoolSize      int           `json:"pool_size"`  // сколько вопросов подходит команде
	PoolTotal     int           `json:"pool_total"` // сколько всего активных вопросов
	Members       []*teamMember `json:"members"`
	NextID        int           `json:"next_id"`
	Round         int           `json:"round"`
	Phase         string        `json:"phase"`
	Rounds        []*teamRound  `json:"rounds"`
	Distance      float64       `json:"distance"`
	RoundsWon     int           `json:"rounds_won,omitempty"`    // колонка истории; в снимке партии обычно нет
	FirstSuccess  *bool         `json:"first_success,omitempty"` // результат первого вопроса в выборке истории
	Version       int64         `json:"version"`

	changed  chan struct{} // закрывается при каждой перемене: так узнают ждущие запросы
	dirty    bool          // есть несохранённые перемены
	lastSeen time.Time     // когда кто-нибудь из игроков заходил в последний раз
}

// partSet — части вопроса у одного игрока. Старые партии хранят одну часть числом.
type partSet []int

func (p partSet) MarshalJSON() ([]byte, error) {
	if len(p) == 1 {
		return json.Marshal(p[0])
	}
	return json.Marshal([]int(p))
}

func (p *partSet) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	if len(b) > 0 && b[0] == '[' {
		var xs []int
		if err := json.Unmarshal(b, &xs); err != nil {
			return err
		}
		*p = xs
		return nil
	}
	var x int
	if err := json.Unmarshal(b, &x); err != nil {
		return err
	}
	*p = partSet{x}
	return nil
}

func optionParts(parts []int) []int {
	var out []int
	for _, p := range parts {
		if p > 0 {
			out = append(out, p)
		}
	}
	return out
}

func (g *teamGame) round() *teamRound { return g.Rounds[g.Round-1] }

// ensure создаёт пустые таблицы ответов: в сохранённой партии пустых таблиц нет (omitempty).
func (r *teamRound) ensure() {
	if r.Answers == nil {
		r.Answers = map[int][]int{}
	}
	if r.PartOf == nil {
		r.PartOf = map[int]partSet{}
	}
	if r.Estimates == nil {
		r.Estimates = map[int]float64{}
	}
	if r.Picks == nil {
		r.Picks = map[int][]int{}
	}
	if r.Submitted == nil {
		r.Submitted = map[int]bool{}
	}
}

// restore готовит партию, прочитанную из базы, к игре.
func (g *teamGame) restore(now time.Time) error {
	if g.Round < 1 || g.Round > len(g.Rounds) || len(g.Rounds) != teamRoundsTotal {
		return fmt.Errorf("партия %s: неверный номер раунда %d", g.ID, g.Round)
	}
	for _, r := range g.Rounds {
		r.ensure()
	}
	g.changed = make(chan struct{})
	g.lastSeen = now
	g.restoreGather()
	if g.Phase == phaseTask && g.Round == 3 {
		g.assignParts(nil) // старая партия на четверых могла оставить вариант нерозданным
	}
	return nil
}

func (g *teamGame) active() []*teamMember {
	out := make([]*teamMember, 0, len(g.Members))
	for _, m := range g.Members {
		if !m.Removed {
			out = append(out, m)
		}
	}
	return out
}

func (g *teamGame) member(id int) *teamMember {
	for _, m := range g.Members {
		if m.ID == id {
			return m
		}
	}
	return nil
}

func (g *teamGame) memberByUser(userID string) *teamMember {
	for _, m := range g.Members {
		if m.UserID == userID {
			return m
		}
	}
	return nil
}

func (g *teamGame) isActive(id int) bool {
	m := g.member(id)
	return m != nil && !m.Removed
}

func (g *teamGame) name(id int) string {
	if m := g.member(id); m != nil {
		return m.Name
	}
	return "?"
}

func (m *teamMember) isOnline(now time.Time) bool {
	return m.polls > 0 || (!m.lastSeen.IsZero() && now.Sub(m.lastSeen) < teamOnlineWindow)
}

// touch отмечает перемену: новая версия, сохранить, разбудить ждущих.
func (g *teamGame) touch(now time.Time) {
	g.checkGather(now)
	g.Version++
	g.UpdatedAt = now
	g.dirty = true
	if g.changed != nil {
		close(g.changed)
	}
	g.changed = make(chan struct{})
}

func (g *teamGame) roundsWon() int {
	n := 0
	for _, r := range g.Rounds {
		if r.Outcome != nil && r.Outcome.Success {
			n++
		}
	}
	return n
}

// В выборке истории из базы нет самих раундов. Ошибка в первом вопросе
// открывает разбор сразу, даже если партия ещё продолжается.
func (g *teamGame) hasFailedRound() bool {
	won, first := g.RoundsWon, g.FirstSuccess
	if len(g.Rounds) > 0 {
		won = g.roundsWon()
		if o := g.Rounds[0].Outcome; o != nil {
			first = &o.Success
		}
	}
	return first != nil && !*first || g.Phase == phaseFinished && won < teamRoundsTotal
}

// ---------------------------------------------------------------- создание

func cleanName(s string, limit int, what string) (string, error) {
	s = strings.Join(strings.Fields(s), " ")
	if s == "" {
		return "", invalid("Введите %s", what)
	}
	if utf8.RuneCountInString(s) > limit {
		return "", invalid("Слишком длинное %s: не больше %d символов", strings.TrimPrefix(what, "ваше "), limit)
	}
	return s, nil
}

// teamKey — название команды для поиска прошлых партий: без регистра, «ё» и лишних пробелов.
func teamKey(name string) string {
	return strings.ReplaceAll(strings.ToLower(strings.Join(strings.Fields(name), " ")), "ё", "е")
}

func newTeamGame(id, teamName string, teamSize int, captain teamUser, captainName string,
	sel teamSelection, rounds []*teamRound, poolSize, poolTotal int, now time.Time, rng *rand.Rand) *teamGame {
	g := &teamGame{
		ID: id, TeamName: teamName, TeamSize: teamSize, CreatedBy: captain.ID,
		CreatedAt: now, UpdatedAt: now, Selection: sel, PoolSize: poolSize, PoolTotal: poolTotal,
		Rounds: rounds, NextID: 1, changed: make(chan struct{}), dirty: true, lastSeen: now,
	}
	g.AdHoc = len(sel.SpecialtyIDs) > 0
	lead := g.addMember(captain.ID, captainName, now)
	if g.AdHoc {
		lead.Avatar = rng.IntN(10000)
	}
	g.startRound(1, now, rng)
	g.Version = 1
	return g
}

func (g *teamGame) addMember(userID, name string, now time.Time) *teamMember {
	m := &teamMember{ID: g.NextID, UserID: userID, Name: name, JoinedAt: now, lastSeen: now, online: true}
	g.NextID++
	g.Members = append(g.Members, m)
	return m
}

// ---------------------------------------------------------------- ход партии

func (g *teamGame) startRound(no int, now time.Time, rng *rand.Rand) {
	g.Round = no
	g.Phase = phaseTask
	r := g.round()
	r.Estimates = map[int]float64{}
	r.Outcome = nil
	// роли раздаются сначала тем, кто сейчас в игре, в случайном порядке
	members := g.active()
	rng.Shuffle(len(members), func(i, j int) { members[i], members[j] = members[j], members[i] })
	slices.SortStableFunc(members, func(a, b *teamMember) int {
		ao, bo := a.isOnline(now), b.isOnline(now)
		switch {
		case ao == bo:
			return 0
		case ao:
			return -1
		default:
			return 1
		}
	})
	r.ensure()
	if len(members) == 0 {
		return // некому раздавать роли; такого не бывает: последнего игрока убрать нельзя
	}
	switch no {
	case 1, 2, 4:
		r.Answers = map[int][]int{}
	case 3:
		r.PartOrder = []int{0}
		for _, i := range rng.Perm(4) {
			r.PartOrder = append(r.PartOrder, i+1)
		}
		r.PartOf = map[int]partSet{}
		g.assignParts(members)
	case 5:
		holders := members[:clamp(len(members)/2, 1, 4)]
		r.SetQuestion = rng.Perm(len(r.Questions))
		r.SetOwner = make([]int, len(r.Questions))
		r.SetPick = make([]int, len(r.Questions))
		r.SetPickBy = make([]int, len(r.Questions))
		for s := range r.SetOwner {
			r.SetOwner[s] = holders[s%len(holders)].ID
			r.SetPick[s] = -1
		}
	case 6:
		r.Holders = nil
		for _, m := range members[:clamp(len(members)/2, 1, len(members))] {
			r.Holders = append(r.Holders, m.ID)
		}
		r.Pool = nil
		for q := range r.Questions {
			for o := range r.Questions[q].Options {
				r.Pool = append(r.Pool, poolOption{q, o})
			}
		}
		rng.Shuffle(len(r.Pool), func(i, j int) { r.Pool[i], r.Pool[j] = r.Pool[j], r.Pool[i] })
		r.Picks = map[int][]int{}
		r.Submitted = map[int]bool{}
		r.Selected = []int{}
	}
}

func clamp(v, lo, hi int) int { return max(lo, min(v, hi)) }

// assignParts раздаёт части вопроса раунда 3: тем, у кого части нет, — следующую нерозданную
// (если всё роздано — копию текста вопроса). Освободившуюся часть ушедшего игрока получает тот,
// у кого лишняя копия текста. При четверых оставшийся вариант получает один из тех, у кого уже есть вариант.
func (g *teamGame) assignParts(order []*teamMember) {
	r := g.round()
	held := map[int]bool{}
	markHeld := func() {
		held = map[int]bool{}
		for _, m := range g.active() {
			for _, p := range r.PartOf[m.ID] {
				held[p] = true
			}
		}
	}
	markHeld()
	next := func() (int, bool) {
		for _, p := range r.PartOrder {
			if !held[p] {
				return p, true
			}
		}
		return 0, false
	}
	for _, m := range order {
		if _, ok := r.PartOf[m.ID]; ok || m.Removed {
			continue
		}
		if donor, extra, ok := g.sharedOption(); ok {
			r.PartOf[donor] = withoutPart(r.PartOf[donor], extra)
			r.PartOf[m.ID] = partSet{extra}
			held[extra] = true
			continue
		}
		p, ok := next()
		if !ok {
			p = 0
		}
		r.PartOf[m.ID] = partSet{p}
		held[p] = true
	}
	for {
		p, ok := next()
		if !ok {
			break
		}
		var copies []*teamMember
		for _, m := range g.active() {
			if parts := r.PartOf[m.ID]; len(parts) == 1 && parts[0] == 0 {
				copies = append(copies, m)
			}
		}
		if len(copies) < 2 {
			break
		}
		r.PartOf[copies[len(copies)-1].ID] = partSet{p}
		held[p] = true
	}
	g.shareOptionsIfFour()
}

func withoutPart(parts partSet, drop int) partSet {
	out := make(partSet, 0, len(parts))
	for _, p := range parts {
		if p != drop {
			out = append(out, p)
		}
	}
	return out
}

// sharedOption — лишний вариант у игрока, которому при четверых достались два.
func (g *teamGame) sharedOption() (donor int, extra int, ok bool) {
	if len(g.active()) < 5 {
		return 0, 0, false
	}
	r := g.round()
	for _, m := range g.active() {
		opts := optionParts(r.PartOf[m.ID])
		if len(opts) >= 2 {
			return m.ID, opts[len(opts)-1], true
		}
	}
	return 0, 0, false
}

// shareOptionsIfFour отдаёт нерозданные варианты, если в команде ровно четверо.
func (g *teamGame) shareOptionsIfFour() {
	if len(g.active()) != 4 {
		return
	}
	r := g.round()
	held := map[int]bool{}
	for _, m := range g.active() {
		for _, p := range r.PartOf[m.ID] {
			held[p] = true
		}
	}
	for _, p := range r.PartOrder {
		if p == 0 || held[p] {
			continue
		}
		var taker *teamMember
		for _, m := range g.active() {
			opts := optionParts(r.PartOf[m.ID])
			if len(opts) == 0 {
				continue
			}
			if taker == nil || len(opts) < len(optionParts(r.PartOf[taker.ID])) {
				taker = m
			}
		}
		if taker == nil {
			return
		}
		r.PartOf[taker.ID] = append(r.PartOf[taker.ID], p)
		held[p] = true
	}
}

// correctShown — показан ли кому-нибудь из команды правильный вариант (раунд 3).
func (g *teamGame) correctShown() bool {
	r := g.round()
	want := r.Questions[0].Correct + 1
	for _, m := range g.active() {
		if slices.Contains(r.PartOf[m.ID], want) {
			return true
		}
	}
	return false
}

func (g *teamGame) holds6(id int) bool { return slices.Contains(g.round().Holders, id) }

// join добавляет игрока в команду (или возвращает ушедшего) и даёт ему роль в текущем раунде.
func (g *teamGame) join(u teamUser, name string, now time.Time) (*teamMember, error) {
	if g.Phase == phaseFinished {
		return nil, conflict("Игра уже закончилась: присоединиться нельзя")
	}
	if g.timedCalibration() {
		return nil, conflict("Сейчас идёт отсчёт. Присоединитесь после ответа команды")
	}
	if m := g.memberByUser(u.ID); m != nil {
		m.Name = name
		if m.Removed {
			m.Removed = false
			g.afterJoin(m)
		}
		return m, nil
	}
	if len(g.Members) >= teamMaxMembers {
		return nil, conflict("В команде уже %d человек: больше не помещается", len(g.Members))
	}
	m := g.addMember(u.ID, name, now)
	g.afterJoin(m)
	return m, nil
}

func (g *teamGame) afterJoin(m *teamMember) {
	if g.Phase == phaseTask && g.Round == 3 {
		g.assignParts([]*teamMember{m})
	}
}

// remove убирает из команды того, кто ушёл из игры, и передаёт его роль другим.
func (g *teamGame) remove(by *teamMember, id int, now time.Time) error {
	m := g.member(id)
	if m == nil || m.Removed {
		return conflict("Этого игрока уже нет в команде")
	}
	if m.ID == by.ID {
		return invalid("Себя убрать нельзя")
	}
	if m.isOnline(now) {
		return conflict("%s сейчас в игре: убрать можно только того, кто вышел", m.Name)
	}
	m.Removed = true
	if g.Phase == phaseCalibration {
		g.checkCalibration() // может быть, ждали только его
		return nil
	}
	if g.Phase != phaseTask {
		return nil
	}
	r := g.round()
	online := func(ms []*teamMember) []*teamMember {
		slices.SortStableFunc(ms, func(a, b *teamMember) int {
			if a.isOnline(now) == b.isOnline(now) {
				return 0
			}
			if a.isOnline(now) {
				return -1
			}
			return 1
		})
		return ms
	}
	switch g.Round {
	case 3:
		delete(r.PartOf, m.ID)
		g.assignParts(nil)
	case 5:
		for s, owner := range r.SetOwner {
			if owner != m.ID {
				continue
			}
			// набор переходит к тому, кто видит вопросы, а если таких нет — к другому хранителю
			var viewers, holders []*teamMember
			for _, a := range g.active() {
				if slices.Contains(r.SetOwner, a.ID) {
					holders = append(holders, a)
				} else {
					viewers = append(viewers, a)
				}
			}
			cands := append(online(viewers), online(holders)...)
			if len(cands) > 0 {
				r.SetOwner[s] = cands[0].ID
			}
		}
	case 6:
		r.Holders = slices.DeleteFunc(r.Holders, func(h int) bool { return h == m.ID })
		delete(r.Picks, m.ID)
		delete(r.Submitted, m.ID)
		if len(r.Holders) == 0 {
			if cands := online(g.active()); len(cands) > 0 {
				r.Holders = []int{cands[0].ID}
			}
		}
	}
	g.checkTask(now)
	return nil
}

// teamAction — действие игрока. Какие поля нужны, зависит от Type.
type teamAction struct {
	Type     string   `json:"type"`
	Question int      `json:"question"`
	Option   int      `json:"option"`
	Set      int      `json:"set"`
	Value    *float64 `json:"value"`
	Member   int      `json:"member"`
	Confirm  bool     `json:"confirm"` // раунд 2: игрок знает, что его ответ последний и закроет раунд
}

func (g *teamGame) act(m *teamMember, a teamAction, now time.Time, rng *rand.Rand) error {
	if m == nil || m.Removed {
		return conflict("Вы не в команде: присоединитесь по ссылке")
	}
	if g.Phase == phaseFinished && a.Type != "remove" {
		return conflict("Игра уже закончилась")
	}
	r := g.round()
	if g.adHocRound() {
		if err := g.checkAdHocAction(m, a, now); err != nil {
			return err
		}
	} else if a.Type == "estimate" {
		if err := g.checkTimedEstimate(m, now); err != nil {
			return err
		}
	}
	inTask := func(rounds ...int) error {
		if g.Phase != phaseTask || !slices.Contains(rounds, g.Round) {
			return conflict("Этот раунд уже закончился")
		}
		return nil
	}
	switch a.Type {
	case "ready":
		if !g.adHocRound() || (g.Phase != phaseGather && g.Phase != phaseResult) {
			return conflict("Сейчас не нужно отмечать готовность")
		}
		m.Ready = true
	case "start_stage":
		if !g.adHocRound() || g.Phase != phaseGather {
			return conflict("Этап сейчас недоступен")
		}
		if !g.teamTogether(now) {
			return conflict("Дождитесь подключения всей команды")
		}
		g.checkGather(now)
		for _, player := range g.Members {
			player.Ready = false
		}
		if !r.Outcome.Success {
			// После ошибки команда всё равно собирается, но пристрелки и метров нет.
			g.startRound(2, now, rng)
			return nil
		}
		end := now.Add(g.numberDuration())
		r.Deadline = &end
		g.Phase = phaseCalibration
	case "answer":
		if err := inTask(1, 2, 4); err != nil {
			return err
		}
		if a.Question < 0 || a.Question >= len(r.Questions) || a.Option < 0 || a.Option >= len(r.Questions[a.Question].Options) {
			return invalid("Нет такого варианта")
		}
		if g.Round == 1 {
			r.Answers[m.ID] = []int{a.Option}
			r.FirstBy = m.ID
			q := r.Questions[0]
			if a.Option == q.Correct {
				g.finishTask(true, m.Name+" ответил(а) правильно", now)
			} else {
				g.finishTask(false, m.Name+" ответил(а) неверно", now)
			}
			return nil
		}
		if g.Round == 2 && !a.Confirm && g.lastToAnswer(m) {
			return conflict("Вы отвечаете последним: после вашего ответа будут приняты ответы всей команды. Выберите вариант и подтвердите ответ")
		}
		ans := r.Answers[m.ID]
		if len(ans) != len(r.Questions) {
			ans = make([]int, len(r.Questions))
			for i := range ans {
				ans[i] = -1
			}
		}
		ans[a.Question] = a.Option
		r.Answers[m.ID] = ans
		g.checkTask(now)
	case "claim":
		if err := inTask(3); err != nil {
			return err
		}
		opts := optionParts(r.PartOf[m.ID])
		if len(opts) == 0 {
			return conflict("У вас текст вопроса, а не вариант ответа")
		}
		if !g.correctShown() {
			return conflict("Правильного варианта пока нет ни у кого: позовите ещё людей")
		}
		r.ClaimBy = m.ID
		correct := false
		for _, p := range opts {
			if p-1 == r.Questions[0].Correct {
				correct = true
			}
		}
		if correct {
			g.finishTask(true, fmt.Sprintf("Правильный вариант был у игрока %s, и команда его нашла", m.Name), now)
		} else if len(opts) > 1 {
			g.finishTask(false, fmt.Sprintf("У игрока %s были неверные варианты", m.Name), now)
		} else {
			g.finishTask(false, fmt.Sprintf("У игрока %s был неверный вариант", m.Name), now)
		}
	case "pick":
		if err := inTask(5); err != nil {
			return err
		}
		if a.Set < 0 || a.Set >= len(r.SetOwner) {
			return invalid("Нет такого набора")
		}
		if r.SetOwner[a.Set] != m.ID {
			return conflict("Набор %s сейчас у другого игрока", setLabels[a.Set])
		}
		if a.Option < 0 || a.Option >= len(r.Questions[r.SetQuestion[a.Set]].Options) {
			return invalid("Нет такого варианта")
		}
		r.SetPick[a.Set] = a.Option
		r.SetPickBy[a.Set] = m.ID
		g.checkTask(now)
	case "toggle":
		if err := inTask(6); err != nil {
			return err
		}
		if !g.holds6(m.ID) {
			return conflict("Варианты выбирают те, кто их видит")
		}
		if a.Option < 0 || a.Option >= len(r.Pool) {
			return invalid("Нет такого варианта")
		}
		picks := r.Picks[m.ID]
		if i := slices.Index(picks, a.Option); i >= 0 {
			r.Picks[m.ID] = slices.Delete(picks, i, i+1)
		} else {
			if len(picks) >= len(r.Questions) {
				return conflict("Уже выбрано %d варианта: сначала снимите один", len(r.Questions))
			}
			r.Picks[m.ID] = append(picks, a.Option)
		}
		delete(r.Submitted, m.ID)
	case "submit":
		if err := inTask(6); err != nil {
			return err
		}
		if !g.holds6(m.ID) {
			return conflict("Ответ отправляют те, кто видит варианты")
		}
		if len(r.Picks[m.ID]) != len(r.Questions) {
			return conflict("Выберите ровно %d варианта", len(r.Questions))
		}
		if g.lastHolder6(m) && !a.Confirm {
			return conflict("Вы отправляете последним: раунд закроется. Подтвердите ответ")
		}
		r.Submitted[m.ID] = true
		r.SubmitBy = m.ID
		g.checkTask(now)
	case "estimate":
		if g.Phase != phaseCalibration {
			return conflict("Пристрелочный вопрос уже закрыт")
		}
		if a.Value == nil || math.IsNaN(*a.Value) || math.IsInf(*a.Value, 0) || math.Abs(*a.Value) > 1e15 {
			return invalid("Введите число")
		}
		r.Estimates[m.ID] = *a.Value
		g.checkCalibration()
	case "next":
		if g.Phase != phaseResult {
			return conflict("Раунд ещё не закончился")
		}
		if o := g.round().Outcome; o != nil && o.Success && !o.Calibrated {
			g.startCalibration(now)
			return nil
		}
		if g.Round == teamRoundsTotal {
			g.Phase = phaseFinished
			g.FinishedAt = &now
			return nil
		}
		if need := g.TeamSize - len(g.active()); need > 0 {
			return conflict("Ждём команду: нужно ещё %d %s. Отправьте им ссылку", need, plural(need, "человек", "человека", "человек"))
		}
		g.startRound(g.Round+1, now, rng)
	case "remove":
		return g.remove(m, a.Member, now)
	default:
		return invalid("Неизвестное действие")
	}
	return nil
}

func plural(n int, one, few, many string) string {
	m10, m100 := n%10, n%100
	switch {
	case m10 == 1 && m100 != 11:
		return one
	case m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14):
		return few
	default:
		return many
	}
}

func (g *teamGame) startCalibration(now time.Time) {
	g.Phase = phaseCalibration
	if !g.adHocRound() {
		end := now.Add(g.numberDuration())
		g.round().Deadline = &end
	}
}

func (g *teamGame) finishTask(success bool, reason string, now time.Time) {
	g.round().Outcome = &teamOutcome{Success: success, Reason: reason}
	if g.adHocRound() {
		g.Phase = phaseGather
		g.Gather = &teamGather{Deadline: now.Add(gatherWindow)}
		g.checkGather(now)
		return
	}
	if success && g.Round == 1 {
		g.startCalibration(now)
		return
	}
	g.Phase = phaseResult
}

// answeredAll — игрок ответил на все вопросы раунда (раунды 2 и 4).
func (r *teamRound) answeredAll(id int) bool {
	ans := r.Answers[id]
	return len(ans) == len(r.Questions) && !slices.Contains(ans, -1)
}

// lastToAnswer — в раунде 2 ждут только ответа m: он закроет раунд, и ответы всей команды
// будут приняты. Такой ответ сервер принимает лишь с подтверждением (teamAction.Confirm).
func (g *teamGame) lastToAnswer(m *teamMember) bool {
	if g.Phase != phaseTask || g.Round != 2 || m == nil || m.Removed {
		return false
	}
	active := g.active()
	if len(active) < g.TeamSize {
		return false // ответ всё равно не закроет раунд: ждём команду
	}
	r := g.round()
	for _, x := range active {
		if r.answeredAll(x.ID) == (x.ID == m.ID) {
			return false // сам уже ответил или ответили не все остальные
		}
	}
	return true
}

// checkTask завершает раунд, где ждут ответов от всех (2, 4) или по всем наборам (5).
func (g *teamGame) checkTask(now time.Time) {
	if g.Phase != phaseTask {
		return
	}
	r := g.round()
	switch g.Round {
	case 2, 4:
		active := g.active()
		if len(active) < g.TeamSize {
			return
		}
		var wrong []string
		for _, m := range active {
			if !r.answeredAll(m.ID) {
				return
			}
			for i, o := range r.Answers[m.ID] {
				if o != r.Questions[i].Correct {
					wrong = append(wrong, m.Name)
					break
				}
			}
		}
		if len(wrong) == 0 {
			g.finishTask(true, "Все ответили правильно", now)
		} else {
			g.finishTask(false, "Ошиблись: "+strings.Join(wrong, ", "), now)
		}
	case 5:
		if slices.Contains(r.SetPick, -1) {
			return
		}
		var wrong []string
		for s, o := range r.SetPick {
			if r.Questions[r.SetQuestion[s]].Correct != o {
				wrong = append(wrong, setLabels[s])
			}
		}
		if len(wrong) == 0 {
			g.finishTask(true, "Во всех наборах выбраны правильные варианты", now)
		} else {
			g.finishTask(false, "Неверно выбрано в наборах: "+strings.Join(wrong, ", "), now)
		}
	case 6:
		active := g.active()
		if len(active) < g.TeamSize {
			return
		}
		holders := g.holders6()
		if len(holders) == 0 {
			return
		}
		for _, m := range holders {
			if !r.Submitted[m.ID] || len(r.Picks[m.ID]) != len(r.Questions) {
				return
			}
		}
		same := true
		first := r.Picks[holders[0].ID]
		for _, m := range holders[1:] {
			if !samePickSet(first, r.Picks[m.ID]) {
				same = false
				break
			}
		}
		wrong := 0
		for _, i := range first {
			po := r.Pool[i]
			if r.Questions[po.Q].Correct != po.O {
				wrong++
			}
		}
		switch {
		case !same:
			g.finishTask(false, "Выбраны разные наборы вариантов", now)
		case wrong > 0:
			g.finishTask(false, fmt.Sprintf("Неверных вариантов: %d из %d", wrong, len(r.Questions)), now)
		default:
			g.finishTask(true, "Все, кто видит варианты, выбрали одинаковые правильные ответы", now)
		}
	}
}

func (g *teamGame) holders6() []*teamMember {
	var out []*teamMember
	for _, m := range g.active() {
		if g.holds6(m.ID) {
			out = append(out, m)
		}
	}
	return out
}

func (g *teamGame) lastHolder6(m *teamMember) bool {
	if g.Phase != phaseTask || g.Round != 6 || m == nil || m.Removed || !g.holds6(m.ID) {
		return false
	}
	if len(g.active()) < g.TeamSize {
		return false
	}
	r := g.round()
	for _, x := range g.holders6() {
		if x.ID == m.ID {
			if r.Submitted[x.ID] {
				return false
			}
			continue
		}
		if !r.Submitted[x.ID] {
			return false
		}
	}
	return true
}

func samePickSet(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	aa, bb := slices.Clone(a), slices.Clone(b)
	slices.Sort(aa)
	slices.Sort(bb)
	return slices.Equal(aa, bb)
}

// checkCalibration считает S и откат, когда на пристрелочный вопрос ответили все.
func (g *teamGame) checkCalibration() {
	if g.Phase != phaseCalibration {
		return
	}
	r := g.round()
	active := g.active()
	if len(active) == 0 {
		return
	}
	for _, m := range active {
		if _, ok := r.Estimates[m.ID]; !ok {
			return
		}
	}
	o := r.Outcome
	o.Scores = nil
	sum := 0.0
	for _, m := range active {
		v := r.Estimates[m.ID]
		p := closeness(v, r.Calibration.Answer)
		sum += p
		o.Scores = append(o.Scores, teamScore{MemberID: m.ID, Name: m.Name, Answer: v, Points: round1(p)})
	}
	o.S = round1(sum / float64(len(active)))
	o.Base = round1(roundBase(g.Round, o.S))
	o.Members = len(active)
	o.Multiplier = 1
	if massRound(g.Round) {
		o.Multiplier = snowMass(len(active))
	}
	o.Gained = round1(o.Base * o.Multiplier)
	o.Calibrated = true
	g.Distance = round1(g.Distance + o.Gained)
	g.Phase = phaseResult
}

// ---------------------------------------------------------------- что видит игрок

type teamView struct {
	NumberSeconds int64            `json:"number_seconds,omitempty"`
	AdHoc         bool             `json:"ad_hoc,omitempty"`
	Restart       *teamCreateInput `json:"restart,omitempty"`
	ID            string           `json:"id"`
	Version       int64            `json:"version"`
	TeamName      string           `json:"team_name"`
	TeamSize      int              `json:"team_size"`
	PoolSize      int              `json:"pool_size"`
	PoolTotal     int              `json:"pool_total"`
	Me            *int             `json:"me"` // номер игрока в команде; null — ещё не присоединился
	Members       []memberView     `json:"members"`
	Round         int              `json:"round"`
	Phase         string           `json:"phase"`
	Distance      float64          `json:"distance"`
	Multiplier    float64          `json:"multiplier"`   // снежная масса команды сейчас
	NeedMembers   int              `json:"need_members"` // скольких не хватает до заявленного размера
	History       []historyView    `json:"history"`
	Task          *taskView        `json:"task,omitempty"`
	Calibration   *calibrationView `json:"calibration,omitempty"`
	Result        *resultView      `json:"result,omitempty"`
}

type memberView struct {
	Ready   bool   `json:"ready,omitempty"`
	Avatar  int    `json:"avatar,omitempty"`
	ID      int    `json:"id"`
	Name    string `json:"name"`
	Online  bool   `json:"online"`
	Captain bool   `json:"captain,omitempty"`
	Done    bool   `json:"done,omitempty"` // уже ответил на то, чего сейчас ждут от всех
	Role    string `json:"role,omitempty"` // раунд 3: question/option; раунды 5–6: holder/viewer
}

type historyView struct {
	GatherFailed bool    `json:"gather_failed,omitempty"`
	Round        int     `json:"round"`
	Success      bool    `json:"success"`
	Pending      bool    `json:"pending,omitempty"` // раунд пройден, идёт пристрелка
	Gained       float64 `json:"gained"`
}

type questionView struct {
	Text    string   `json:"text"`
	Hard    bool     `json:"hard,omitempty"`
	Options []string `json:"options,omitempty"`
	My      *int     `json:"my"`
	// Votes — раунд 2: кто какой вариант выбрал, номера игроков по вариантам. Правильный
	// вариант не раскрывается: видно только, как ответила команда.
	Votes  [][]int    `json:"votes,omitempty"`
	Topics []topicTag `json:"topics,omitempty"`
}

type setView struct {
	Set     int      `json:"set"`
	Label   string   `json:"label"`
	Options []string `json:"options,omitempty"` // только у хранителя набора
	Picked  *int     `json:"picked"`            // только у хранителя набора
	Owner   int      `json:"owner"`
	Done    bool     `json:"done"`
}

type taskView struct {
	Role      string         `json:"role,omitempty"` // раунды 5–6: holder или viewer
	Questions []questionView `json:"questions,omitempty"`
	Final     bool           `json:"final,omitempty"` // раунд 2: ваш ответ последний и закроет раунд

	PartKind     string     `json:"part_kind,omitempty"` // раунд 3: question или option
	PartText     string     `json:"part_text,omitempty"`
	PartOptions  []string   `json:"part_options,omitempty"` // раунд 3: варианты этого игрока
	PartTopics   []topicTag `json:"part_topics,omitempty"`  // темы, если достался текст вопроса
	CorrectShown bool       `json:"correct_shown,omitempty"`
	PartsShown   int        `json:"parts_shown,omitempty"`
	PartsTotal   int        `json:"parts_total,omitempty"`
	Sets         []setView  `json:"sets,omitempty"`

	Pool          []string `json:"pool,omitempty"`
	Selected      []int    `json:"selected,omitempty"`
	SelectedCount int      `json:"selected_count,omitempty"`
	HoldersTotal  int      `json:"holders_total,omitempty"`
}

type calibrationView struct {
	RemainingMS int64      `json:"remaining_ms,omitempty"`
	DurationMS  int64      `json:"duration_ms,omitempty"`
	Text        string     `json:"text"`
	Topics      []topicTag `json:"topics,omitempty"`
	My          *float64   `json:"my"`
	Answered    int        `json:"answered"`
	Total       int        `json:"total"`
}

type answerView struct {
	Name    string `json:"name"`
	Text    string `json:"text"`
	OK      bool   `json:"ok"`
	Claimed bool   `json:"claimed,omitempty"`
}

type revealView struct {
	Text        string       `json:"text"`
	Topics      []topicTag   `json:"topics,omitempty"`
	Hard        bool         `json:"hard,omitempty"`
	Label       string       `json:"label,omitempty"` // раунд 5: какой набор был к этому вопросу
	Correct     string       `json:"correct"`
	Explanation string       `json:"explanation,omitempty"`
	Answers     []answerView `json:"answers,omitempty"`
}

type resultView struct {
	Success    bool         `json:"success"`
	Reason     string       `json:"reason"`
	Calibrated bool         `json:"calibrated"`
	S          float64      `json:"s"`
	Base       float64      `json:"base"`
	Multiplier float64      `json:"multiplier"`
	Members    int          `json:"members"`
	Gained     float64      `json:"gained"`
	Scores     []teamScore  `json:"scores,omitempty"`
	Number     *revealView  `json:"number,omitempty"`
	Questions  []revealView `json:"questions"`
	Selected   []answerView `json:"selected,omitempty"` // раунд 6: что выбрала команда
	Picks      []holderPick `json:"picks,omitempty"`    // раунд 6: выбор каждого хранителя
}

type holderPick struct {
	Name     string       `json:"name"`
	Selected []answerView `json:"selected"`
	OK       bool         `json:"ok"`
}

func (g *teamGame) view(me *teamMember, now time.Time) teamView {
	active := g.active()
	v := teamView{
		AdHoc: g.adHocRound(),
		ID:    g.ID, Version: g.Version, TeamName: g.TeamName, TeamSize: g.TeamSize,
		PoolSize: g.PoolSize, PoolTotal: g.PoolTotal, Round: g.Round, Phase: g.Phase,
		Distance: g.Distance, Multiplier: snowMass(len(active)),
		NeedMembers: max(0, g.TeamSize-len(active)), History: g.roundHistory(now),
	}
	if me != nil && !me.Removed {
		id := me.ID
		v.Me = &id
	}
	r := g.round()
	for _, m := range active {
		mv := memberView{ID: m.ID, Name: m.Name, Online: m.isOnline(now), Captain: m.UserID == g.CreatedBy}
		if v.AdHoc {
			mv.Ready = m.Ready
		}
		if v.AdHoc || g.Round == 2 {
			mv.Avatar = m.Avatar
		}
		switch {
		case g.Phase == phaseCalibration:
			_, mv.Done = r.Estimates[m.ID]
		case g.Phase != phaseTask:
		case g.Round == 2 || g.Round == 4:
			mv.Done = r.answeredAll(m.ID)
		case g.Round == 3:
			if parts, ok := r.PartOf[m.ID]; ok && len(parts) > 0 {
				mv.Role = "option"
				if slices.Contains(parts, 0) {
					mv.Role = "question"
				}
			}
		case g.Round == 5:
			mv.Role = "viewer"
			if slices.Contains(r.SetOwner, m.ID) {
				mv.Role = "holder"
				mv.Done = true
				for s, owner := range r.SetOwner {
					if owner == m.ID && r.SetPick[s] < 0 {
						mv.Done = false
					}
				}
			}
		case g.Round == 6:
			mv.Role = "viewer"
			if g.holds6(m.ID) {
				mv.Role = "holder"
				mv.Done = r.Submitted[m.ID]
			}
		}
		v.Members = append(v.Members, mv)
	}
	if v.Me == nil {
		return v // чужому — только общая картина: команда, раунд, ком
	}
	switch g.Phase {
	case phaseGather:
		if r.Outcome.Success {
			v.NumberSeconds = int64(g.numberDuration() / time.Second)
		} else {
			v.Result = g.resultView(r)
		}
	case phaseTask:
		if !v.AdHoc || me.UserID == g.CreatedBy {
			v.Task = g.taskView(me)
		}
	case phaseCalibration:
		c := &calibrationView{Text: r.Calibration.Text, Topics: r.Calibration.Topics, Total: len(active)}
		if r.Deadline != nil {
			c.DurationMS = g.numberDuration().Milliseconds()
			c.RemainingMS = max(0, r.Deadline.Sub(now).Milliseconds())
		}
		for _, m := range active {
			if _, ok := r.Estimates[m.ID]; ok {
				c.Answered++
			}
		}
		if e, ok := r.Estimates[me.ID]; ok {
			c.My = &e
		}
		v.Calibration = c
	case phaseResult:
		v.Result = g.resultView(r)
	case phaseFinished:
		if v.AdHoc {
			v.Result = g.resultView(r)
			if me.UserID == g.CreatedBy {
				v.Restart = &teamCreateInput{TeamName: g.TeamName, TeamSize: g.TeamSize, PlayerName: me.Name, teamSelection: g.Selection}
			}
		}
	}
	return v
}

// votes — раунд 2: номера игроков, выбравших каждый вариант единственного вопроса.
func (r *teamRound) votes(active []*teamMember) [][]int {
	q := r.Questions[0]
	out := make([][]int, len(q.Options))
	for i := range out {
		out[i] = []int{}
	}
	for _, m := range active {
		if ans := r.Answers[m.ID]; len(ans) > 0 && ans[0] >= 0 && ans[0] < len(out) {
			out[ans[0]] = append(out[ans[0]], m.ID)
		}
	}
	return out
}

func (g *teamGame) taskView(me *teamMember) *taskView {
	r := g.round()
	t := &taskView{}
	questions := func(withOptions bool) {
		for i, q := range r.Questions {
			qv := questionView{Text: q.Text, Hard: q.Hard, Topics: q.Topics}
			if withOptions {
				qv.Options = q.Options
				if ans := r.Answers[me.ID]; i < len(ans) && ans[i] >= 0 {
					o := ans[i]
					qv.My = &o
				}
			}
			t.Questions = append(t.Questions, qv)
		}
	}
	switch g.Round {
	case 1, 2, 4:
		questions(true)
		if g.Round == 2 {
			t.Questions[0].Votes = r.votes(g.active())
			t.Final = g.lastToAnswer(me)
		}
	case 3:
		q := r.Questions[0]
		t.PartsTotal = 1 + len(q.Options)
		held := map[int]bool{}
		for _, m := range g.active() {
			for _, p := range r.PartOf[m.ID] {
				held[p] = true
			}
		}
		t.PartsShown = len(held)
		t.CorrectShown = g.correctShown()
		if parts, ok := r.PartOf[me.ID]; ok && len(parts) > 0 {
			if slices.Contains(parts, 0) {
				t.PartKind, t.PartText, t.PartTopics = "question", q.Text, q.Topics
			} else {
				for _, p := range optionParts(parts) {
					t.PartOptions = append(t.PartOptions, q.Options[p-1])
				}
				t.PartKind, t.PartText = "option", t.PartOptions[0]
			}
		}
	case 5:
		mine := slices.Contains(r.SetOwner, me.ID)
		viewers := false
		for _, m := range g.active() {
			if !slices.Contains(r.SetOwner, m.ID) {
				viewers = true
			}
		}
		t.Role = "viewer"
		if mine {
			t.Role = "holder"
		}
		if !mine || !viewers { // некому читать вопросы — хранитель видит их сам
			questions(false)
		}
		for s, owner := range r.SetOwner {
			sv := setView{Set: s, Label: setLabels[s], Owner: owner, Done: r.SetPick[s] >= 0}
			if owner == me.ID {
				sv.Options = r.Questions[r.SetQuestion[s]].Options
				if p := r.SetPick[s]; p >= 0 {
					sv.Picked = &p
				}
			}
			t.Sets = append(t.Sets, sv)
		}
	case 6:
		mine := g.holds6(me.ID)
		t.Role = "viewer"
		if mine {
			t.Role = "holder"
		}
		if !mine || len(r.Holders) >= len(g.active()) {
			questions(false)
		}
		holders := g.holders6()
		t.HoldersTotal = len(holders)
		for _, h := range holders {
			if r.Submitted[h.ID] {
				t.SelectedCount++
			}
		}
		t.Final = g.lastHolder6(me)
		if mine {
			for _, po := range r.Pool {
				t.Pool = append(t.Pool, r.Questions[po.Q].Options[po.O])
			}
			t.Selected = slices.Clone(r.Picks[me.ID])
		}
	}
	return t
}

func (g *teamGame) resultView(r *teamRound) *resultView {
	o := r.Outcome
	res := &resultView{
		Success: o.Success, Reason: o.Reason, Calibrated: o.Calibrated, S: o.S, Base: o.Base,
		Multiplier: o.Multiplier, Members: o.Members, Gained: o.Gained, Scores: o.Scores,
		Questions: []revealView{},
	}
	if o.Calibrated {
		c := r.Calibration
		res.Number = &revealView{Text: c.Text, Topics: c.Topics, Correct: c.AnswerText, Explanation: c.Explanation}
	}
	for i, q := range r.Questions {
		rv := revealView{Text: q.Text, Hard: q.Hard, Topics: q.Topics, Correct: q.Options[q.Correct], Explanation: q.Explanation}
		switch g.Round {
		case 1, 2, 4:
			for _, m := range g.Members {
				ans := r.Answers[m.ID]
				if i < len(ans) && ans[i] >= 0 && (!m.Removed || g.Round == 1) {
					rv.Answers = append(rv.Answers, answerView{Name: m.Name, Text: q.Options[ans[i]], OK: ans[i] == q.Correct})
				}
			}
		case 3:
			for _, m := range g.Members {
				if m.Removed {
					continue
				}
				for _, p := range optionParts(r.PartOf[m.ID]) {
					rv.Answers = append(rv.Answers, answerView{Name: m.Name, Text: q.Options[p-1], OK: p-1 == q.Correct, Claimed: r.ClaimBy == m.ID})
				}
			}
		case 5:
			s := slices.Index(r.SetQuestion, i)
			rv.Label = setLabels[s]
			if p := r.SetPick[s]; p >= 0 {
				rv.Answers = []answerView{{Name: g.name(r.SetPickBy[s]), Text: q.Options[p], OK: p == q.Correct}}
			}
		}
		res.Questions = append(res.Questions, rv)
	}
	if g.Round == 6 {
		reveal := func(ids []int) []answerView {
			out := make([]answerView, 0, len(ids))
			for _, i := range ids {
				if i < 0 || i >= len(r.Pool) {
					continue
				}
				po := r.Pool[i]
				q := r.Questions[po.Q]
				out = append(out, answerView{Text: q.Options[po.O], OK: q.Correct == po.O})
			}
			return out
		}
		if len(r.Picks) > 0 {
			for _, m := range g.Members {
				if m.Removed || !slices.Contains(r.Holders, m.ID) {
					continue
				}
				picks := reveal(r.Picks[m.ID])
				ok := len(picks) == len(r.Questions)
				for _, a := range picks {
					if !a.OK {
						ok = false
					}
				}
				res.Picks = append(res.Picks, holderPick{Name: m.Name, Selected: picks, OK: ok})
			}
			if len(res.Picks) > 0 {
				res.Selected = res.Picks[0].Selected
			}
		} else {
			res.Selected = reveal(r.Selected)
		}
	}
	return res
}

// ---------------------------------------------------------------- вопросы для партии

// teamCatalog — активные вопросы с темами и специальностями.
type teamCatalog struct {
	Specialties []catalogSpecialty
	Topics      []catalogTopic
	Questions   []catalogQuestion
}

type catalogSpecialty struct {
	ID   int64  `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}

type catalogTopic struct {
	ID        int64             `json:"id"`
	Name      string            `json:"name"`
	Subtopics []catalogSubtopic `json:"subtopics"`
}

type catalogSubtopic struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type catalogQuestion struct {
	ID           int64
	Kind         string // choice или number
	Hard         bool
	Text         string
	Correct      string
	Wrong        []string
	Answer       float64
	AnswerText   string
	Explanation  string
	Links        []catalogLink
	SpecialtyIDs []int64
}

// catalogLink — тема вопроса и его подтемы в ней (пусто — вопрос в теме без подтемы).
type catalogLink struct {
	Topic     int64   `json:"topic"`
	Subtopics []int64 `json:"subtopics"`
}

// Прежний формат выбора тем и подтем для старых клиентов.
func (s teamSelection) matchesTopics(q *catalogQuestion) bool {
	for _, l := range q.Links {
		if len(l.Subtopics) == 0 {
			if slices.Contains(s.TopicIDs, l.Topic) {
				return true
			}
			continue
		}
		for _, sub := range l.Subtopics {
			if slices.Contains(s.SubtopicIDs, sub) {
				return true
			}
		}
	}
	return false
}

// generalPool формирует общую выборку до распределения по раундам.
// В каталоге одна запись на вопрос, даже если у него несколько тем и специальностей.
func (c *teamCatalog) generalPool(sel teamSelection, asked map[int64]bool) []*catalogQuestion {
	roles := make(map[int64]bool)
	for _, id := range sel.SpecialtyIDs {
		roles[id] = true
	}
	var pool []*catalogQuestion
	topics := make(map[int64]bool)
	for i := range c.Questions {
		q := &c.Questions[i]
		if !slices.ContainsFunc(q.SpecialtyIDs, func(id int64) bool { return roles[id] }) {
			continue
		}
		pool = append(pool, q)
		for _, link := range q.Links {
			topics[link.Topic] = true
		}
	}
	// Темы не расширяем за счёт общих вопросов. Даже одна подтема в другой
	// теме исключает вопрос из общих, в том числе если у неё нет специальности.
	for i := range c.Questions {
		q := &c.Questions[i]
		if len(q.SpecialtyIDs) != 0 || slices.ContainsFunc(q.Links, func(l catalogLink) bool { return len(l.Subtopics) > 0 }) {
			continue
		}
		if slices.ContainsFunc(q.Links, func(l catalogLink) bool { return topics[l.Topic] }) {
			pool = append(pool, q)
		}
	}
	if len(asked) == 0 {
		return pool
	}
	fresh := make([]*catalogQuestion, 0, len(pool))
	var choice, number int
	for _, q := range pool {
		if asked[q.ID] {
			continue
		}
		fresh = append(fresh, q)
		if q.Kind == "number" {
			number++
		} else {
			choice++
		}
	}
	if choice >= teamNeedChoice && number >= teamNeedNumber {
		return fresh
	}
	return pool // отменяем исключение целиком, не только для недостающего типа
}

// topicTags — темы вопроса с подтемами, в том порядке, в каком темы и подтемы идут в каталоге.
func (c *teamCatalog) topicTags(q *catalogQuestion) []topicTag {
	var tags []topicTag
	for _, t := range c.Topics {
		i := slices.IndexFunc(q.Links, func(l catalogLink) bool { return l.Topic == t.ID })
		if i < 0 {
			continue
		}
		tag := topicTag{Name: t.Name}
		for _, sub := range t.Subtopics {
			if slices.Contains(q.Links[i].Subtopics, sub.ID) {
				tag.Subtopics = append(tag.Subtopics, sub.Name)
			}
		}
		tags = append(tags, tag)
	}
	return tags
}

func (c *teamCatalog) toTeamQuestion(q *catalogQuestion, rng *rand.Rand) teamQuestion {
	tq := teamQuestion{ID: q.ID, Hard: q.Hard, Text: q.Text, Explanation: q.Explanation, Topics: c.topicTags(q)}
	if q.Kind == "number" {
		tq.Answer, tq.AnswerText = q.Answer, q.AnswerText
		return tq
	}
	tq.Options = append([]string{q.Correct}, q.Wrong...)
	rng.Shuffle(len(tq.Options), func(i, j int) { tq.Options[i], tq.Options[j] = tq.Options[j], tq.Options[i] })
	tq.Correct = slices.Index(tq.Options, q.Correct)
	return tq
}

// drawDeck распределяет общую выборку по раундам. Не хватает лёгких — берутся
// сложные, и наоборот. Добор из других тем оставлен только для старых клиентов.
func drawDeck(c *teamCatalog, sel teamSelection, asked map[int64]bool, rng *rand.Rand) (rounds []*teamRound, poolSize int, err error) {
	var easy, hard, numbers, allNumbers []*catalogQuestion
	var pool []*catalogQuestion
	if len(sel.SpecialtyIDs) > 0 {
		pool = c.generalPool(sel, asked)
		asked = nil // история уже учтена или полностью отменена
	} else {
		for i := range c.Questions {
			q := &c.Questions[i]
			if q.Kind == "number" {
				allNumbers = append(allNumbers, q)
			}
			if sel.matchesTopics(q) {
				pool = append(pool, q)
			}
		}
	}
	poolSize = len(pool)
	for _, q := range pool {
		switch {
		case q.Kind == "number":
			numbers = append(numbers, q)
		case q.Hard:
			hard = append(hard, q)
		default:
			easy = append(easy, q)
		}
	}
	if n := len(easy) + len(hard); n < teamNeedChoice {
		return nil, poolSize, invalid("Для этого состава доступно %d %s с вариантами. Для игры нужно хотя бы %d",
			n, plural(n, "вопрос", "вопроса", "вопросов"), teamNeedChoice)
	}
	if len(sel.SpecialtyIDs) > 0 && len(numbers) < teamNeedNumber {
		return nil, poolSize, invalid("Для этого состава доступно %d вопросов с числом. Для игры нужно хотя бы %d", len(numbers), teamNeedNumber)
	}
	if len(numbers) == 0 && len(allNumbers) == 0 {
		return nil, poolSize, invalid("В базе нет ни одного вопроса с числом: без них не посчитать, как далеко катится ком")
	}
	// Сначала свежие, среди равноценных — профильные, затем общие.
	priority := func(q *catalogQuestion) int {
		p := 0
		if asked[q.ID] {
			p += 2
		}
		if len(sel.SpecialtyIDs) > 0 && len(q.SpecialtyIDs) == 0 {
			p++
		}
		return p
	}
	order := func(qs []*catalogQuestion) []*catalogQuestion {
		rng.Shuffle(len(qs), func(i, j int) { qs[i], qs[j] = qs[j], qs[i] })
		slices.SortStableFunc(qs, func(a, b *catalogQuestion) int {
			return priority(a) - priority(b)
		})
		return qs
	}
	take := func(src *[]*catalogQuestion, n int) []*catalogQuestion {
		n = max(0, min(n, len(*src)))
		out := (*src)[:n:n]
		*src = (*src)[n:]
		return out
	}
	// Свежий вопрос другой сложности лучше повтора: сначала свежие сложные на места сложных и
	// свежие лёгкие на места лёгких, потом свежие на чужие места, и только потом заданные раньше.
	split := func(qs []*catalogQuestion) (fresh, old []*catalogQuestion) {
		for _, q := range order(qs) {
			if asked[q.ID] {
				old = append(old, q)
			} else {
				fresh = append(fresh, q)
			}
		}
		return fresh, old
	}
	freshEasy, oldEasy := split(easy)
	freshHard, oldHard := split(hard)
	numbers = order(numbers)
	if len(sel.SpecialtyIDs) > 0 {
		if err := reserveAdHocPair(freshEasy, numbers); err != nil {
			return nil, poolSize, err
		}
	}
	var easyPicked, hardPicked []*catalogQuestion
	for _, step := range []struct {
		dst  *[]*catalogQuestion
		need int
		src  *[]*catalogQuestion
	}{
		{&hardPicked, teamNeedHard, &freshHard}, {&easyPicked, teamNeedEasy, &freshEasy},
		{&hardPicked, teamNeedHard, &freshEasy}, {&easyPicked, teamNeedEasy, &freshHard},
		{&hardPicked, teamNeedHard, &oldHard}, {&easyPicked, teamNeedEasy, &oldEasy},
		{&hardPicked, teamNeedHard, &oldEasy}, {&easyPicked, teamNeedEasy, &oldHard},
	} {
		*step.dst = append(*step.dst, take(step.src, step.need-len(*step.dst))...)
	}
	// запас: заменить вопрос, чьи варианты совпали с вариантами другого
	spares := slices.Concat(freshEasy, freshHard, oldEasy, oldHard)

	seen := map[int64]bool{}
	for _, q := range numbers {
		seen[q.ID] = true
	}
	for _, q := range order(allNumbers) {
		if !seen[q.ID] {
			numbers = append(numbers, q)
		}
	}
	for len(numbers) < teamNeedNumber { // вопросов с числом совсем мало — повторяем
		numbers = append(numbers, numbers...)
	}

	plan := [][]*catalogQuestion{
		easyPicked[0:1], easyPicked[1:2], easyPicked[2:3],
		append(slices.Clone(easyPicked[3:6]), hardPicked[0]),
		append(slices.Clone(easyPicked[6:9]), hardPicked[1]),
		append(slices.Clone(easyPicked[9:12]), hardPicked[2]),
	}
	// в раунде 6 все варианты лежат вперемешку: одинаковых текстов там быть не должно
	r6 := plan[5]
	for i := 1; i < len(r6); i++ {
		for clashes(r6[:i], r6[i]) {
			j := slices.IndexFunc(spares, func(s *catalogQuestion) bool { return s.Hard == r6[i].Hard && !clashes(r6[:i], s) })
			if j < 0 {
				j = slices.IndexFunc(spares, func(s *catalogQuestion) bool { return !clashes(r6[:i], s) })
			}
			if j < 0 {
				break // заменить нечем: пусть будет как есть
			}
			r6[i], spares = spares[j], slices.Delete(spares, j, j+1)
		}
	}
	for i, qs := range plan {
		r := &teamRound{No: i + 1}
		rng.Shuffle(len(qs), func(a, b int) { qs[a], qs[b] = qs[b], qs[a] })
		for _, q := range qs {
			r.Questions = append(r.Questions, c.toTeamQuestion(q, rng))
		}
		r.Calibration = c.toTeamQuestion(numbers[i], rng)
		rounds = append(rounds, r)
	}
	return rounds, poolSize, nil
}

func optionKeys(q *catalogQuestion) []string {
	out := []string{teamKey(q.Correct)}
	for _, w := range q.Wrong {
		out = append(out, teamKey(w))
	}
	return out
}

func clashes(others []*catalogQuestion, q *catalogQuestion) bool {
	keys := optionKeys(q)
	for _, o := range others {
		for _, k := range optionKeys(o) {
			if slices.Contains(keys, k) {
				return true
			}
		}
	}
	return false
}

// questionIDs — полная колода, включая ещё не начатые раунды.
func (g *teamGame) questionIDs() []int64 {
	var ids []int64
	for _, r := range g.Rounds {
		for _, q := range r.Questions {
			ids = append(ids, q.ID)
		}
		ids = append(ids, r.Calibration.ID)
	}
	return ids
}

// markAsked учитывает только задания начатых раундов и реально открытые
// пристрелки. В старых снимках тоже есть номер раунда и признак успеха.
func (g *teamGame) markAsked(asked map[int64]bool) {
	for i, r := range g.Rounds {
		if i >= g.Round {
			break
		}
		for _, q := range r.Questions {
			asked[q.ID] = true
		}
		if r.Outcome != nil && r.Outcome.Success && !(i == g.Round-1 && g.Phase == phaseGather) {
			asked[r.Calibration.ID] = true
		}
	}
}

func formatNumber(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }
