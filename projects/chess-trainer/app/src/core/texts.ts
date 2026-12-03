import type { BlunderType, Phase } from './types';

export const TYPE_LABEL: Record<BlunderType, string> = {
  hung: 'Поставив фігуру під бій',
  loose: 'Лишив фігуру без захисту',
  mate: 'Пропустив мат',
  take: 'Не взяв те, що висіло',
  win: 'Упустив виграш',
  check: 'Пропустив удар із шахом',
  tactic: 'Пропустив тактичний удар',
  pos: 'Помилка в розрахунку',
};

export const PHASE_LABEL: Record<Phase, string> = { op: 'дебют', mid: 'мітельшпіль', end: 'ендшпіль' };

export const RESULT_LABEL: Record<string, string> = {
  win: 'Перемога',
  checkmated: 'Мат',
  resigned: 'Здався',
  timeout: 'Час вийшов',
  abandoned: 'Покинув партію',
  stalemate: 'Пат',
  agreed: 'Нічия за згодою',
  repetition: 'Повторення ходів',
  insufficient: 'Недостатньо матеріалу',
  '50move': 'Правило 50 ходів',
  timevsinsufficient: 'Час проти голого короля',
};
