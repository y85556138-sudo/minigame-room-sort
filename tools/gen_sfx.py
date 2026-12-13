# -*- coding: utf-8 -*-
"""
gen_sfx.py — 程序化合成游戏音效（自产 WAV，零版权风险）
输出到 E:/minigame_room_sort/audio/
22050Hz 单声道 16-bit，短促清脆，适合休闲消除类玩法
"""
import math, os, struct, wave, random

SR = 22050
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'audio')
os.makedirs(OUT, exist_ok=True)

def env_ad(i, n, attack=0.01, decay_pow=2.5):
    """attack(比例) + 幂衰减包络"""
    t = i / n
    a = min(1.0, t / max(attack, 1e-6))
    d = (1 - t) ** decay_pow
    return a * d

def note(freq, dur, vol=0.5, harmonics=((1, 1.0),), vibrato=0.0, vib_hz=6.0,
         slide=1.0, attack=0.01):
    n = int(SR * dur)
    out = []
    for i in range(n):
        t = i / SR
        f = freq * (slide ** t) * (1 + vibrato * math.sin(2 * math.pi * vib_hz * t))
        ph = 2 * math.pi * f * t
        # 频率滑动时用相位积分更自然，但短音误差可忽略
        s = 0.0
        for mul, amp in harmonics:
            s += amp * math.sin(ph * mul)
        s *= vol * env_ad(i, n, attack)
        out.append(s)
    return out

def noise(dur, vol=0.4, decay_pow=3.0, highpass=0.0):
    n = int(SR * dur)
    out, prev = [], 0.0
    for i in range(n):
        v = random.uniform(-1, 1)
        if highpass > 0:
            v = v - prev * highpass
        prev = v
        out.append(v * vol * ((1 - i / n) ** decay_pow))
    return out

def silence(dur):
    return [0.0] * int(SR * dur)

def mix_at(buf, pos_sec, frag, gain=1.0):
    start = int(pos_sec * SR)
    need = start + len(frag)
    if need > len(buf):
        buf.extend([0.0] * (need - len(buf)))
    for i, v in enumerate(frag):
        buf[start + i] += v * gain

def normalize(buf, peak=0.85):
    m = max(1e-9, max(abs(v) for v in buf))
    k = peak / m
    return [v * k for v in buf]

def save(name, buf):
    buf = normalize(buf)
    path = os.path.join(OUT, name + '.wav')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = bytearray()
        for v in buf:
            frames += struct.pack('<h', int(max(-1, min(1, v)) * 32767))
        w.writeframes(bytes(frames))
    print(name + '.wav', len(buf) / SR, 's', os.path.getsize(path), 'bytes')

SIN = ((1, 1.0),)                                  # 纯音
SIN2 = ((1, 1.0), (2, 0.35))                       # 加第二谐波，更"叮"
SIN3 = ((1, 1.0), (2, 0.3), (3, 0.15))             # 更亮
SQRISH = ((1, 1.0), (3, 0.33), (5, 0.15))          # 方波感，复古

# match —— 消除：C6-E6-G6 三连闪光"叮"
buf = []
for k, f in enumerate([1046.5, 1318.5, 1568.0]):
    mix_at(buf, k * 0.055, note(f, 0.16, 0.42, SIN2, attack=0.005), 1.0 - k * 0.1)
mix_at(buf, 0.0, noise(0.05, 0.10, highpass=0.4))
save('match', buf)

# coin —— 金币：经典街机 B5→E6
buf = silence(0.05)
mix_at(buf, 0.0, note(987.8, 0.07, 0.45, SIN2, attack=0.002))
mix_at(buf, 0.07, note(1318.5, 0.30, 0.45, SIN2, vibrato=0.006, vib_hz=9, attack=0.002))
save('coin', buf)

# combo —— 连击：四音上行琶音+闪尾
buf = []
for k, f in enumerate([523.3, 659.3, 784.0, 1046.5]):
    mix_at(buf, k * 0.06, note(f, 0.14, 0.4, SQRISH, attack=0.004), 0.9)
mix_at(buf, 0.24, note(2093.0, 0.18, 0.18, SIN, attack=0.002))
save('combo', buf)

# win —— 胜利：大调号角 5 音 + 长尾
buf = []
for k, f in enumerate([523.3, 659.3, 784.0, 1046.5, 1318.5]):
    mix_at(buf, k * 0.11, note(f, 0.45, 0.4, SIN3, vibrato=0.012, vib_hz=6, attack=0.01), 1.0)
mix_at(buf, 0.55, note(1568.0, 0.55, 0.35, SIN3, vibrato=0.015, vib_hz=6))
mix_at(buf, 0.55, noise(0.5, 0.10, decay_pow=2.0, highpass=0.3))
save('win', buf)

# lose —— 失败：下行四音，带滑落
buf = []
for k, f in enumerate([392.0, 329.6, 261.6, 196.0]):
    mix_at(buf, k * 0.15, note(f, 0.38, 0.42, SIN, slide=0.9, attack=0.01))
save('lose', buf)

# error —— 出错：低频闷响
buf = note(196.0, 0.10, 0.4, SQRISH, slide=0.85)
mix_at(buf, 0.10, note(147.0, 0.18, 0.4, SQRISH, slide=0.8))
save('error', buf)

# ice —— 冰裂：噪声脆裂 + 高频冰晶
buf = noise(0.10, 0.5, decay_pow=2.0, highpass=0.5)
mix_at(buf, 0.02, note(2400.0, 0.08, 0.2, SIN, attack=0.001))
mix_at(buf, 0.09, note(1800.0, 0.10, 0.18, SIN, slide=0.7, attack=0.001))
save('ice', buf)

# ghost —— 幽灵：下滑颤音
buf = note(420.0, 0.35, 0.4, SIN, slide=0.55, vibrato=0.05, vib_hz=8)
mix_at(buf, 0.18, note(500.0, 0.28, 0.3, SIN, slide=0.5, vibrato=0.06, vib_hz=7))
save('ghost', buf)

# flip —— 翻牌：短促双击（自产，避免依赖挑选误差）
buf = noise(0.03, 0.5, decay_pow=4.0, highpass=0.4)
mix_at(buf, 0.045, note(880.0, 0.05, 0.25, SIN2, attack=0.002))
save('flip', buf)

# unlock —— 解锁：两段"咔嗒"
buf = noise(0.04, 0.55, decay_pow=3.5, highpass=0.35)
mix_at(buf, 0.10, note(660.0, 0.09, 0.35, SIN3, attack=0.002))
mix_at(buf, 0.16, noise(0.05, 0.3, decay_pow=4.0, highpass=0.4))
save('unlock', buf)

print('ALL DONE ->', OUT)
