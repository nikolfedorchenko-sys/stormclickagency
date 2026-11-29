"""Звукова доріжка ролика Storm Click, напрям A «Табло».

Усе синтезовано кодом – без чужих записів і прав на них. Музики немає: її додають у застосунку.
Розклад подій – timeline.js (той самий, що в promo.js). Результат – ../out/audio.wav, 48 кГц, стерео.

    python3 audio.py             – грім, розряди, кліки, тихий перехід між сценами
    python3 audio.py --ambient   – те саме плюс тло з вітру й дощу (якщо ролик піде без музики)

Потрібен Python 3 з numpy.
"""
import json
import os
import sys
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, 'timeline.js'), encoding='utf-8') as f:
    _src = f.read()
TL = json.loads(_src[_src.index('= {') + 2 : _src.rindex('}') + 1])

SR = 48000
FPS = TL['fps']
DUR = TL['frames'] / FPS
N = int(SR * DUR)
AMBIENT = '--ambient' in sys.argv
rng = np.random.default_rng(20261129)


def sec(frame):
    return frame / FPS


T_HOOK = sec(TL['hook'])
T_ROWS = [sec(f) for f in TL['rows']]
T_STEPS = [sec(f) for f in TL['steps']]
T_CTA = sec(TL['cta'])
T_FAR = [sec(f) for f in TL['far']]
# переходи між сценами – середина виходу сцени
T_CUTS = [sec((TL['scene%d' % i]['out'] + TL['scene%d' % i]['to']) / 2) for i in (1, 2, 3)]


def white(n):
    return rng.standard_normal(n)


def band(x, lo=None, hi=None, order=3):
    """Фільтр у частотній області: lo – зріз низьких, hi – зріз високих, Гц."""
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    h = np.ones_like(f)
    if lo:
        h *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-6)) ** (2 * order))
    if hi:
        h *= 1 / np.sqrt(1 + (f / hi) ** (2 * order))
    return np.fft.irfft(spec * h, len(x))


def decay(n, tau, attack=0.002):
    t = np.arange(n) / SR
    return np.minimum(1, t / attack) * np.exp(-t / tau)


def norm(x):
    return x / (np.max(np.abs(x)) + 1e-9)


def reverb(x, tau=0.5, length=1.6, wet=0.3, hi=3200):
    """Простір: згортка з шумом, що згасає."""
    m = int(length * SR)
    ir = band(white(m), 150, hi) * decay(m, tau, 0.004)
    ir /= np.sqrt(np.sum(ir ** 2))
    k = len(x) + m
    y = np.fft.irfft(np.fft.rfft(x, k) * np.fft.rfft(ir, k), k)
    y[: len(x)] += x * (1 - wet) / wet
    return y * wet


def place(mix, sig, t0, gain=1.0, pan=0.0):
    i = int(round(t0 * SR))
    if i >= N:
        return
    sig = sig[: N - i]
    mix[0, i : i + len(sig)] += sig * gain * np.sqrt((1 - pan) / 2) * 1.414
    mix[1, i : i + len(sig)] += sig * gain * np.sqrt((1 + pan) / 2) * 1.414


def crack(bursts=6, spread=0.2, bright=1.0):
    """Тріск розряду: кілька коротких сплесків шуму."""
    n = int(0.6 * SR)
    env = np.zeros(n)
    times = np.sort(np.concatenate([[0], rng.uniform(0.012, spread, bursts - 1)]))
    for j, t0 in enumerate(times):
        i = int(t0 * SR)
        env[i:] += decay(n - i, rng.uniform(0.018, 0.05), 0.0008) * (1.0 if j == 0 else rng.uniform(0.25, 0.7))
    return norm(band(white(n), 500 * bright, 7500 * bright) * env)


def thunder(length=3.2, power=1.0):
    """Грім: тріск, удар і гуркіт, що котиться й згасає.

    Динамік телефона майже не відтворює нічого нижче 150–200 Гц, тому тіло грому – у середині
    (150–900 Гц), а в удару є гармоніки: низ лишається для навушників, але грім чути й без нього.
    """
    n = int(length * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    c = crack(7, 0.24)
    out[: len(c)] += c * 0.9
    # удар: синус, що падає з 75 до 38 Гц, і його гармоніки
    f = 38 + 37 * np.exp(-t / 0.12)
    ph = 2 * np.pi * np.cumsum(f) / SR
    thump = np.sin(ph) + 0.6 * np.sin(2 * ph) + 0.45 * np.sin(3 * ph) + 0.3 * np.sin(5 * ph)
    out += norm(thump) * decay(n, 0.3, 0.004) * 0.7
    # гуркіт: шум із повільними хвилями гучності – низький і середній
    waves = 0.55 + 0.45 * norm(band(white(n), None, 3.5, 2))
    out += norm(band(white(n), 28, 150) * waves) * decay(n, length / 3.4, 0.03) * 0.6
    waves2 = 0.5 + 0.5 * norm(band(white(n), None, 6, 2))
    out += norm(band(white(n), 150, 900, 2) * waves2) * decay(n, length / 4.2, 0.012) * 0.75
    y = reverb(out, tau=0.6, length=1.8, wet=0.28)
    return norm(y) * power


def zap(pitch=1.0):
    """Розряд, що вмикає рядок табло: яскравий тріск, гудіння і короткий удар."""
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    c = crack(3, 0.06, bright=1.5 * pitch)[:n] * 0.9
    saw = 2 * ((t * 104 * pitch) % 1) - 1
    buzz = band(saw * (0.6 + 0.4 * white(n)), 300, 3400) * decay(n, 0.075, 0.002)
    thump = np.sin(2 * np.pi * 150 * pitch * t) * decay(n, 0.07, 0.003)
    y = c + norm(buzz) * 0.5 + thump * 0.5
    return norm(reverb(y, tau=0.22, length=0.7, wet=0.2, hi=5000))


def tick(bright=1.0):
    """Клік: крок увімкнувся."""
    n = int(0.3 * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * 1900 * bright * t) * decay(n, 0.011, 0.0005)
    snap = band(white(n), 3000 * bright, 12000) * decay(n, 0.004, 0.0003)
    fizz = band(white(n), 4200 * bright, 13000) * decay(n, 0.05, 0.004)
    low = np.sin(2 * np.pi * 210 * t) * decay(n, 0.03, 0.001)
    y = body * 0.6 + norm(snap) * 0.7 + norm(fizz) * 0.22 + low * 0.45
    return norm(reverb(y, tau=0.12, length=0.4, wet=0.14, hi=7000))


def press():
    """Кнопка натиснулась: глухий удар і клац."""
    n = int(0.4 * SR)
    t = np.arange(n) / SR
    f = 150 + 90 * np.exp(-t / 0.03)
    thunk = np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(n, 0.075, 0.002)
    return norm(thunk + tick(0.8)[:n] * 0.5)


def whoosh(length=0.5):
    """Перехід між сценами."""
    n = int(length * SR)
    t = np.arange(n) / SR
    env = np.exp(-((t - length * 0.55) ** 2) / (2 * (length * 0.2) ** 2))
    return norm(band(white(n), 260, 2600, 2) * env)


def bed():
    """Тло: вітер і дощ. Наприкінці стихає."""
    t = np.arange(N) / SR
    wind = norm(band(white(N), 110, 850, 2)) * (0.6 + 0.4 * norm(band(white(N), None, 0.6, 2)))
    rain = norm(band(white(N), 2800, 11000, 2))
    fade = np.clip(t / 0.4, 0, 1) * np.clip((14.2 - t) / 2.2, 0, 1)
    return wind * fade, rain * fade


def limit(mix, drive, ceiling_db):
    """Обмежувач із зазором уперед: притримує лише найгучніші піки й не ріже хвилю –
    тихі події лишаються тихими, а після кодування в AAC справжній пік нижчий за −1 дБ."""
    x = mix * drive
    hop = SR // 1000                                   # 1 мс
    peak = np.max(np.abs(x), axis=0)
    blocks = peak[: len(peak) // hop * hop].reshape(-1, hop).max(axis=1)
    wide = np.maximum.reduce([np.roll(blocks, k) for k in range(-4, 5)])   # ±4 мс
    env = np.repeat(wide, hop)
    env = np.concatenate([env, np.full(len(peak) - len(env), env[-1])])
    win = np.hanning(int(0.006 * SR))
    env = np.convolve(env, win / win.sum(), mode='same')
    gain = np.minimum(1.0, 1.0 / np.maximum(env, 1e-9))
    y = x * gain
    return y * 10 ** (ceiling_db / 20) / np.max(np.abs(y))


def main():
    mix = np.zeros((2, N))
    if AMBIENT:
        wind, rain = bed()
        mix[0] += wind * 0.06 + rain * 0.015
        mix[1] += np.roll(wind, SR // 7) * 0.06 + np.roll(rain, SR // 11) * 0.015

    # Гучність за важливістю: грім – найгучніший, розряди рядків тихіші, кліки ще тихіші, далекий грім – ледь чутно.
    place(mix, thunder(3.2), T_HOOK, 1.0, 0.25)          # удар у ціну – праворуч, як блискавка
    for i, t0 in enumerate(T_ROWS):
        place(mix, zap(1.0 + 0.12 * i), t0, 0.36, 0.35)
    for i, t0 in enumerate(T_STEPS):
        place(mix, tick(1.0 + 0.1 * i), t0, 0.2, -0.3)
    place(mix, thunder(3.0), T_CTA, 0.95, 0.25)          # удар у кнопку
    place(mix, press(), T_CTA + 0.02, 0.5, 0.0)
    for j, t0 in enumerate(T_FAR):                       # далекий грім запізнюється за відблиском
        place(mix, band(thunder(2.4), None, 1400), t0 + 0.3, 0.07, 0.5 if j == 0 else -0.5)
    for t0 in T_CUTS:
        place(mix, whoosh(), t0 - 0.27, 0.05, 0.0)

    # остання третина секунди – тиша
    t = np.arange(N) / SR
    mix *= np.clip((DUR - 0.3 - t) / 0.35, 0, 1)
    mix = limit(mix, drive=2.6, ceiling_db=-1.9)

    out = os.path.join(HERE, '..', 'out', 'audio.wav')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    pcm = (mix.T * 32767).astype('<i2')
    with wave.open(out, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())

    # Звіт: гучність кожної події на повній смузі і в смузі динаміка телефона (вище 300 Гц), дБ відносно стелі
    def level(x, t0, t1):
        seg = x[:, int(t0 * SR) : int(t1 * SR)]
        return 20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-9)

    hp = np.stack([band(mix[0], 300), band(mix[1], 300)])
    print('Готово:', os.path.normpath(out), '· пік %.1f дБ' % (20 * np.log10(np.max(np.abs(mix)))), '· тло: %s' % ('так' if AMBIENT else 'ні'))
    print('подія            уся смуга   вище 300 Гц')
    for name, t0, d in [('грім (ціна)', T_HOOK, 0.6), ('розряд рядка 2', T_ROWS[1], 0.25), ('клік кроку 2', T_STEPS[1], 0.12),
                        ('грім (кнопка)', T_CTA, 0.6), ('далекий грім', T_FAR[1] + 0.3, 0.8), ('перехід', T_CUTS[1] - 0.15, 0.3)]:
        print('%-16s %7.1f дБ  %7.1f дБ' % (name, level(mix, t0, t0 + d), level(hp, t0, t0 + d)))


if __name__ == '__main__':
    main()
