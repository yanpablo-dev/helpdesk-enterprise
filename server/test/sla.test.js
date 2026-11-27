import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priorityFrom, dueDates, slaState, canTransition, netResolutionMinutes, DEFAULT_SLA } from '../src/sla.js';

const MIN = 60_000;

test('matriz impacto × urgência define a prioridade', () => {
  assert.equal(priorityFrom('alto', 'alta'), 'critica');
  assert.equal(priorityFrom('alto', 'baixa'), 'media');
  assert.equal(priorityFrom('medio', 'media'), 'media');
  assert.equal(priorityFrom('baixo', 'baixa'), 'baixa');
  assert.throws(() => priorityFrom('enorme', 'alta'));
});

test('prazos de resposta e solução partem da abertura', () => {
  const created = new Date('2026-01-10T10:00:00Z');
  const d = dueDates(created, DEFAULT_SLA.critica);
  assert.equal(d.response_due_at.toISOString(), '2026-01-10T10:15:00.000Z');
  assert.equal(d.resolution_due_at.toISOString(), '2026-01-10T14:00:00.000Z');
});

function ticket(overrides = {}) {
  const created = new Date('2026-01-10T10:00:00Z');
  return { created_at: created, status: 'em_atendimento', paused_minutes: 0, paused_since: null,
    resolved_at: null, resolution_breached: false, ...dueDates(created, DEFAULT_SLA.alta), ...overrides };
}

test('SLA no prazo, em risco e violado', () => {
  const t = ticket(); // alta: 8 h
  assert.equal(slaState(t, DEFAULT_SLA.alta, new Date('2026-01-10T12:00:00Z')).status, 'no_prazo');
  assert.equal(slaState(t, DEFAULT_SLA.alta, new Date('2026-01-10T16:30:00Z')).status, 'em_risco'); // 81%
  const late = slaState(t, DEFAULT_SLA.alta, new Date('2026-01-10T19:00:00Z'));
  assert.equal(late.status, 'violado');
  assert.equal(late.remaining_minutes, -60);
});

test('tempo aguardando o solicitante não conta no SLA', () => {
  // ficou 3 h pausado: o prazo efetivo passa de 18h para 21h
  const t = ticket({ paused_minutes: 180 });
  const s = slaState(t, DEFAULT_SLA.alta, new Date('2026-01-10T19:00:00Z'));
  assert.equal(s.status, 'em_risco');
  assert.equal(s.effective_due_at, '2026-01-10T21:00:00.000Z');

  const paused = ticket({ status: 'aguardando_solicitante', paused_since: new Date('2026-01-10T12:00:00Z') });
  const p = slaState(paused, DEFAULT_SLA.alta, new Date('2026-01-10T20:00:00Z'));
  assert.equal(p.status, 'pausado');
  assert.equal(p.paused_minutes, 480);
});

test('chamado resolvido fica cumprido ou violado conforme a hora da solução', () => {
  const ok = ticket({ status: 'resolvido', resolved_at: new Date('2026-01-10T15:00:00Z') });
  assert.equal(slaState(ok, DEFAULT_SLA.alta).status, 'cumprido');
  const late = ticket({ status: 'resolvido', resolved_at: new Date('2026-01-10T18:30:00Z') });
  assert.equal(slaState(late, DEFAULT_SLA.alta).status, 'violado');
});

test('tempo líquido de resolução desconta pausas', () => {
  const t = ticket({ resolved_at: new Date(new Date('2026-01-10T10:00:00Z').getTime() + 300 * MIN), paused_minutes: 120 });
  assert.equal(netResolutionMinutes(t), 180);
  assert.equal(netResolutionMinutes(ticket()), null);
});

test('transições de status', () => {
  assert.ok(canTransition('novo', 'em_atendimento'));
  assert.ok(canTransition('resolvido', 'em_atendimento')); // reabertura
  assert.ok(!canTransition('fechado', 'em_atendimento'));
  assert.ok(!canTransition('cancelado', 'resolvido'));
});
