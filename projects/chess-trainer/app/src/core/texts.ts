import { plural } from './plan';
import type { BlunderType, Outcome, Phase } from './types';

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

/** Назва розминки – за тим, які задачі в ній справді будуть. */
export function warmupTitle(count: number, pure: boolean): string {
  if (!count) return 'Задачі з твоїх партій';
  const n = `${count} ${plural(count, 'задача', 'задачі', 'задач')}`;
  return pure ? `${n} на зівки` : `${n}: зівки і тактика`;
}

/** Чим закінчилась партія – із зазначенням, хто здався чи в кого вийшов час. */
export function endText(out: Outcome, myRes: string, opRes: string): string {
  if (out === 'win') {
    return ({ checkmated: 'мат', resigned: 'суперник здався', timeout: 'у суперника вийшов час', abandoned: 'суперник покинув партію' } as Record<string, string>)[opRes] || '';
  }
  if (out === 'loss') {
    return ({ checkmated: 'мат', resigned: 'ти здався', timeout: 'у тебе вийшов час', abandoned: 'ти покинув партію' } as Record<string, string>)[myRes] || '';
  }
  return (RESULT_LABEL[myRes] || '').toLowerCase();
}
