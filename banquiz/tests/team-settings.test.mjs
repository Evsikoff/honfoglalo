import test from 'node:test';
import assert from 'node:assert/strict';
import { lobbySettings, teamRoute } from '../web/team.js';

test('прямое приглашение отличается от возврата из «Ваших игр»', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(teamRoute('#/team/' + id), { id, invited: true });
  assert.deepEqual(teamRoute('#/team/' + id + '?resume'), { id, invited: false });
  assert.equal(teamRoute('#/team/bad'), null);
  assert.equal(teamRoute('#/play'), null);
});

const ongoing = { id: 'secret', team_name: 'Сегодня', player_name: 'Ира', specialty_ids: [1, 1, 2, 2, 3, 4], round: 1 };
const finished = { team_name: 'Вчера', player_name: 'Оля', specialty_ids: [1, 1, 3, 4], finished_at: '2026-12-19' };

test('последняя незавершённая партия восстанавливает все специальности, без ссылки на игру', () => {
  for (const last_team of [null, finished]) {
    const settings = lobbySettings({ games: [ongoing, finished], last_team }, null);
    assert.deepEqual(settings, {
      team_name: 'Сегодня', player_name: 'Ира', specialty_ids: [1, 1, 2, 2, 3, 4],
    });
  }
});

test('правки формы имеют приоритет над историей, даже если счётчики обнулены', () => {
  const cat = { games: [ongoing], last_team: finished };
  for (const specialty_ids of [[], [2, 2, 4]]) {
    const draft = { team_name: 'Новая', player_name: '', specialty_ids };
    assert.deepEqual(lobbySettings(cat, draft), draft);
    assert.deepEqual(lobbySettings({ games: [] }, draft), draft);
  }
});

test('повреждённые настройки и старые игры без специальностей не ломают форму', () => {
  const cat = { games: [], last_team: { team_name: 'Архив', player_name: 'Ира' } };
  assert.deepEqual(lobbySettings(cat, { ...ongoing, specialty_ids: '1,2' }), {
    team_name: 'Архив', player_name: 'Ира', specialty_ids: [],
  });
  assert.deepEqual(lobbySettings({ games: [], last_team: null }, null), {
    team_name: '', player_name: '', specialty_ids: [],
  });
});
