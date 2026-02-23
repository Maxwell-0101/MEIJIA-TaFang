/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Shield, Target, Rocket as RocketIcon, Trophy, RotateCcw, AlertTriangle } from 'lucide-react';

// --- Types & Constants ---

type Point = { x: number; y: number };

interface Entity {
  id: string;
  update: (delta: number) => boolean; // returns false if entity should be removed
  draw: (ctx: CanvasRenderingContext2D) => void;
}

const COLORS = {
  bg: 'transparent',
  turret: '#eab308',
  enemy: '#ef4444',
  interceptor: '#ffffff',
  explosion: '#f59e0b',
  trail: 'rgba(255, 255, 255, 0.4)',
  enemyTrail: 'rgba(239, 68, 68, 0.2)',
};

const TURRET_COUNT = 8;
const INITIAL_AMMO = Array(TURRET_COUNT).fill(50).map((v, i) => (i === 3 || i === 4 ? 100 : 50));
const CARD_INTERVAL = 30000; // 30 seconds in ms

// --- Audio Helpers ---
const playExplosionSound = () => {
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  
  oscillator.type = 'sawtooth';
  oscillator.frequency.setValueAtTime(100, ctx.currentTime);
  oscillator.frequency.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
  
  gain.gain.setValueAtTime(0.1, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
  
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  
  oscillator.start();
  oscillator.stop(ctx.currentTime + 0.5);
};

// --- Game Classes ---

class EnemyRocket implements Entity {
  id: string;
  start: Point;
  end: Point;
  pos: Point;
  speed: number;
  progress: number = 0;
  isDestroyed: boolean = false;

  constructor(width: number, height: number, targetX: number) {
    this.id = Math.random().toString(36).substr(2, 9);
    this.start = { x: Math.random() * width, y: 0 };
    this.end = { x: targetX, y: height - 40 };
    this.pos = { ...this.start };
    this.speed = (0.0002 + Math.random() * 0.0003) / 2; // progress per ms (doubled from /4)
  }

  update(delta: number): boolean {
    if (this.isDestroyed) return false;
    this.progress += this.speed * delta;
    this.pos.x = this.start.x + (this.end.x - this.start.x) * this.progress;
    this.pos.y = this.start.y + (this.end.y - this.start.y) * this.progress;
    return this.progress < 1;
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.translate(this.pos.x, this.pos.y);
    
    // Calculate angle for rotation
    const dx = this.end.x - this.start.x;
    const dy = this.end.y - this.start.y;
    const angle = Math.atan2(dy, dx);
    ctx.rotate(angle + Math.PI / 2);

    // Rocket Body
    ctx.fillStyle = '#444';
    ctx.fillRect(-6, -30, 12, 50);
    
    // Nose cone
    ctx.fillStyle = COLORS.enemy;
    ctx.beginPath();
    ctx.moveTo(-6, -30);
    ctx.lineTo(6, -30);
    ctx.lineTo(0, -50);
    ctx.fill();

    // Fins
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.moveTo(-6, 10);
    ctx.lineTo(-16, 24);
    ctx.lineTo(-6, 20);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(6, 10);
    ctx.lineTo(16, 24);
    ctx.lineTo(6, 20);
    ctx.fill();

    // Engine Glow
    const glow = Math.random() * 10 + 10;
    const gradient = ctx.createRadialGradient(0, 20, 0, 0, 20, glow);
    gradient.addColorStop(0, '#ff4400');
    gradient.addColorStop(1, 'transparent');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 20, glow, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Trail
    ctx.beginPath();
    ctx.strokeStyle = COLORS.enemyTrail;
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1;
    ctx.moveTo(this.start.x, this.start.y);
    ctx.lineTo(this.pos.x, this.pos.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

class Interceptor implements Entity {
  id: string;
  start: Point;
  clickTarget: Point;
  target: Point;
  pos: Point;
  speed: number = 0.6; // pixels per ms
  distance: number;
  traveled: number = 0;
  onExplode: (pos: Point) => void;
  hasExplodedAtTarget: boolean = false;

  constructor(start: Point, clickTarget: Point, onExplode: (pos: Point) => void) {
    this.id = Math.random().toString(36).substr(2, 9);
    this.start = start;
    this.clickTarget = clickTarget;
    
    // Calculate direction to fly off-screen (infinite range)
    const dx = clickTarget.x - start.x;
    const dy = clickTarget.y - start.y;
    const angle = Math.atan2(dy, dx);
    const length = 3000; // Far off-screen
    
    this.target = {
      x: start.x + Math.cos(angle) * length,
      y: start.y + Math.sin(angle) * length
    };
    
    this.pos = { ...start };
    this.distance = Math.sqrt(Math.pow(this.target.x - start.x, 2) + Math.pow(this.target.y - start.y, 2));
    this.onExplode = onExplode;
  }

  update(delta: number): boolean {
    this.traveled += this.speed * delta;
    const ratio = Math.min(this.traveled / this.distance, 1);
    this.pos.x = this.start.x + (this.target.x - this.start.x) * ratio;
    this.pos.y = this.start.y + (this.target.y - this.start.y) * ratio;

    // Check if reached click target
    if (!this.hasExplodedAtTarget) {
      const distToClick = Math.sqrt(Math.pow(this.pos.x - this.clickTarget.x, 2) + Math.pow(this.pos.y - this.clickTarget.y, 2));
      // If we are close to the click target or have passed it
      const dotProduct = (this.pos.x - this.start.x) * (this.clickTarget.x - this.start.x) + (this.pos.y - this.start.y) * (this.clickTarget.y - this.start.y);
      const startToClickDistSq = Math.pow(this.clickTarget.x - this.start.x, 2) + Math.pow(this.clickTarget.y - this.start.y, 2);
      
      if (distToClick < 10 || dotProduct > startToClickDistSq) {
        this.onExplode(this.clickTarget);
        this.hasExplodedAtTarget = true;
      }
    }

    // Remove if off-screen (with some margin)
    return this.pos.y > -100 && this.pos.y < 2000 && this.pos.x > -100 && this.pos.x < 3000;
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    ctx.translate(this.pos.x, this.pos.y);
    
    const dx = this.target.x - this.start.x;
    const dy = this.target.y - this.start.y;
    const angle = Math.atan2(dy, dx);
    ctx.rotate(angle + Math.PI / 2);

    // Missile Body
    ctx.fillStyle = '#ddd';
    ctx.fillRect(-2, -10, 4, 15);
    
    // Nose
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.moveTo(-2, -10);
    ctx.lineTo(2, -10);
    ctx.lineTo(0, -15);
    ctx.fill();

    // Engine Flame
    const flameHeight = Math.random() * 10 + 5;
    const grad = ctx.createLinearGradient(0, 5, 0, 5 + flameHeight);
    grad.addColorStop(0, '#00ffff');
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.fillRect(-1.5, 5, 3, flameHeight);

    ctx.restore();

    // Trail
    ctx.beginPath();
    ctx.strokeStyle = COLORS.trail;
    ctx.lineWidth = 2;
    ctx.moveTo(this.start.x, this.start.y);
    ctx.lineTo(this.pos.x, this.pos.y);
    ctx.stroke();

    // Draw target marker at click position
    if (!this.hasExplodedAtTarget) {
      ctx.strokeStyle = COLORS.interceptor;
      ctx.lineWidth = 2;
      const s = 6;
      ctx.beginPath();
      ctx.moveTo(this.clickTarget.x - s, this.clickTarget.y - s);
      ctx.lineTo(this.clickTarget.x + s, this.clickTarget.y + s);
      ctx.moveTo(this.clickTarget.x + s, this.clickTarget.y - s);
      ctx.lineTo(this.clickTarget.x - s, this.clickTarget.y + s);
      ctx.stroke();
    }
  }
}

class Explosion implements Entity {
  id: string;
  pos: Point;
  radius: number = 0;
  maxRadius: number = 100;
  growthSpeed: number = 0.2; // radius per ms
  life: number = 1; // 1 to 0
  isFading: boolean = false;

  constructor(pos: Point) {
    this.id = Math.random().toString(36).substr(2, 9);
    this.pos = pos;
  }

  update(delta: number): boolean {
    if (!this.isFading) {
      this.radius += this.growthSpeed * delta;
      if (this.radius >= this.maxRadius) {
        this.isFading = true;
      }
    } else {
      this.life -= 0.003 * delta;
    }
    return this.life > 0;
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    const alpha = this.life;
    
    // Outer glow
    const grad = ctx.createRadialGradient(this.pos.x, this.pos.y, 0, this.pos.x, this.pos.y, this.radius);
    grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    grad.addColorStop(0.2, `rgba(255, 200, 50, ${alpha * 0.8})`);
    grad.addColorStop(0.5, `rgba(245, 158, 11, ${alpha * 0.4})`);
    grad.addColorStop(1, 'transparent');
    
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(this.pos.x, this.pos.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    
    // Shockwave ring
    if (!this.isFading) {
      ctx.beginPath();
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * 0.5})`;
      ctx.lineWidth = 4;
      ctx.arc(this.pos.x, this.pos.y, this.radius * 0.8, 0, Math.PI * 2);
      ctx.stroke();
    }
    
    ctx.restore();
  }
}

// --- Main Component ---

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameState, setGameState] = useState<'menu' | 'playing' | 'win' | 'gameover'>('menu');
  const [score, setScore] = useState(0);
  const [ammo, setAmmo] = useState(INITIAL_AMMO);
  const [language, setLanguage] = useState<'zh' | 'en'>('zh');
  const [shake, setShake] = useState(0);
  const [difficulty, setDifficulty] = useState<1 | 2 | 3>(1);
  const [defenseCards, setDefenseCards] = useState(0);
  const [cardTimer, setCardTimer] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  
  const winScore = 150;
  const speedMultiplier = difficulty === 1 ? 1 : difficulty === 2 ? 1.5 : 2;
  const spawnMultiplier = difficulty === 3 ? 1.5 : 1;

  // Game entities refs to avoid React re-renders for every frame
  const entitiesRef = useRef<{
    enemies: EnemyRocket[];
    interceptors: Interceptor[];
    explosions: Explosion[];
    turrets: { x: number; active: boolean; id: number }[];
  }>({
    enemies: [],
    interceptors: [],
    explosions: [],
    turrets: [],
  });

  const lastTimeRef = useRef<number>(0);
  const spawnTimerRef = useRef<number>(0);

  const t = {
    zh: {
      title: 'MEIJIA 新星防御',
      start: '开始游戏',
      restart: '再玩一次',
      win: '任务成功！',
      lose: '防线崩溃...',
      score: '得分',
      ammo: '弹药',
      objective: '达到目标分数以获得胜利',
      controls: '点击屏幕发射拦截导弹',
      menu: '返回主菜单',
      difficulty: '选择难度',
      d1: '简单 (150分)',
      d2: '适中 (150分)',
      d3: '困难 (150分)',
      defenseCard: '防御卡',
      useCard: '使用防御卡 (修复炮台)',
      exit: '退出游戏',
      resume: '继续游戏',
      quitConfirm: '确定要退出吗？',
      left: '左翼',
      middle: '中枢',
      right: '右翼',
    },
    en: {
      title: 'MEIJIA Nova Defense',
      start: 'Start Game',
      restart: 'Play Again',
      menu: 'Main Menu',
      difficulty: 'Select Difficulty',
      d1: 'Simple (150pts)',
      d2: 'Moderate (150pts)',
      d3: 'Hard (150pts)',
      defenseCard: 'Defense Card',
      useCard: 'Use Defense Card (Repair Turret)',
      exit: 'Exit Game',
      resume: 'Resume',
      quitConfirm: 'Are you sure you want to quit?',
      win: 'Mission Success!',
      lose: 'Defense Breached...',
      score: 'Score',
      ammo: 'Ammo',
      objective: 'Reach target score to win',
      controls: 'Click to fire interceptors',
      left: 'Left',
      middle: 'Center',
      right: 'Right',
    }
  }[language];

  const initGame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const w = canvas.width;
    const h = canvas.height;

    entitiesRef.current = {
      enemies: [],
      interceptors: [],
      explosions: [],
      turrets: Array.from({ length: TURRET_COUNT }, (_, i) => ({
        x: (canvas.width / (TURRET_COUNT - 1)) * i,
        active: true,
        id: i
      })),
    };
    setScore(0);
    setAmmo(INITIAL_AMMO);
    setGameState('playing');
    setIsPaused(false);
    setDefenseCards(0);
    setCardTimer(0);
    lastTimeRef.current = performance.now();
  }, []);

  const useDefenseCard = () => {
    if (defenseCards <= 0) return;
    
    // Find first destroyed turret
    const destroyedTurret = entitiesRef.current.turrets.find(t => !t.active);
    if (destroyedTurret) {
      destroyedTurret.active = true;
      setAmmo(prev => {
        const next = [...(prev as any)];
        next[destroyedTurret.id] = 100;
        return next as any;
      });
      setDefenseCards(prev => prev - 1);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent | React.TouchEvent) => {
    // Try to play music on first interaction if not playing
    if (audioRef.current && !isMuted) {
      audioRef.current.play().catch(() => {});
    }

    if (gameState !== 'playing') return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    
    const x = ((clientX - rect.left) / rect.width) * canvas.width;
    const y = ((clientY - rect.top) / rect.height) * canvas.height;

    // Find best turret: active, has ammo, and closest
    let bestTurret: typeof entitiesRef.current.turrets[0] | null = null;
    let minDist = Infinity;

    entitiesRef.current.turrets.forEach(t => {
      if (t.active && (ammo as any)[t.id] > 0) {
        const dist = Math.abs(t.x - x);
        if (dist < minDist) {
          minDist = dist;
          bestTurret = t;
        }
      }
    });

    if (bestTurret) {
      const turret = bestTurret as typeof entitiesRef.current.turrets[0];
      setAmmo(prev => {
        const next = [...(prev as any)];
        next[turret.id] -= 1;
        return next as any;
      });
      
      const interceptor = new Interceptor(
        { x: turret.x, y: canvas.height - 40 },
        { x, y },
        (pos) => {
          entitiesRef.current.explosions.push(new Explosion(pos));
        }
      );
      entitiesRef.current.interceptors.push(interceptor);
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (parent) {
        canvas.width = parent.clientWidth;
        canvas.height = parent.clientHeight;
      }
    };
    window.addEventListener('resize', resize);
    resize();

    let animationFrameId: number;

    const loop = (time: number) => {
      const delta = time - lastTimeRef.current;
      lastTimeRef.current = time;

      if (gameState === 'playing' && !isPaused) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = COLORS.bg;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Spawn enemies
          spawnTimerRef.current += delta;
          setCardTimer(prev => {
            const next = prev + delta;
            if (next >= CARD_INTERVAL) {
              setDefenseCards(c => c + 1);
              return 0;
            }
            return next;
          });

          const baseSpawnRate = Math.max(2000 - score * 5, 500);
          const spawnRate = baseSpawnRate / spawnMultiplier;
          
          if (spawnTimerRef.current > spawnRate) {
            spawnTimerRef.current = 0;
            // Target a random turret
            const targets = entitiesRef.current.turrets.filter(t => t.active);
            if (targets.length > 0) {
              const target = targets[Math.floor(Math.random() * targets.length)];
              const rocket = new EnemyRocket(canvas.width, canvas.height, target.x);
              rocket.speed *= speedMultiplier;
              entitiesRef.current.enemies.push(rocket);
            }
          }

          // Update & Draw entities
          if (shake > 0) {
            ctx.save();
            const dx = (Math.random() - 0.5) * shake;
            const dy = (Math.random() - 0.5) * shake;
            ctx.translate(dx, dy);
            setShake(s => Math.max(0, s - 0.5));
          }

          entitiesRef.current.interceptors = entitiesRef.current.interceptors.filter(i => {
            const active = i.update(delta);
            i.draw(ctx);
            return active;
          });

          entitiesRef.current.explosions = entitiesRef.current.explosions.filter(e => {
            const active = e.update(delta);
            e.draw(ctx);
            return active;
          });

          entitiesRef.current.enemies = entitiesRef.current.enemies.filter(enemy => {
            const active = enemy.update(delta);
            
            // Collision with explosions
            entitiesRef.current.explosions.forEach(exp => {
              const dist = Math.sqrt(Math.pow(enemy.pos.x - exp.pos.x, 2) + Math.pow(enemy.pos.y - exp.pos.y, 2));
              if (dist < exp.radius) {
                if (!enemy.isDestroyed) {
                  enemy.isDestroyed = true;
                  setScore(s => s + 5);
                  playExplosionSound();
                }
              }
            });

            // Collision with interceptors (Penetration)
            entitiesRef.current.interceptors.forEach(inter => {
              const dist = Math.sqrt(Math.pow(enemy.pos.x - inter.pos.x, 2) + Math.pow(enemy.pos.y - inter.pos.y, 2));
              if (dist < 25) { // Threshold for hitting the rocket
                if (!enemy.isDestroyed) {
                  enemy.isDestroyed = true;
                  setScore(s => s + 5);
                  playExplosionSound();
                  // Create explosion at impact point
                  entitiesRef.current.explosions.push(new Explosion({ ...enemy.pos }));
                }
              }
            });

            if (!active && !enemy.isDestroyed) {
              // Hit ground - check for turret damage
              let hit = false;
              entitiesRef.current.turrets.forEach(t => {
                if (t.active && Math.abs(t.x - enemy.pos.x) < 40) {
                  t.active = false;
                  hit = true;
                }
              });
              if (hit) setShake(20);
              entitiesRef.current.explosions.push(new Explosion(enemy.pos));
            }

            enemy.draw(ctx);
            return active && !enemy.isDestroyed;
          });

          if (shake > 0) ctx.restore();

          // Draw Ground
          ctx.fillStyle = 'rgba(26, 26, 26, 0.8)';
          ctx.fillRect(0, canvas.height - 20, canvas.width, 20);

          // Draw Turrets
          entitiesRef.current.turrets.forEach(t => {
            if (t.active) {
              ctx.save();
              ctx.translate(t.x, canvas.height - 20);
              
              // Turret Base (Battleship style) - Yellow theme
              ctx.fillStyle = '#eab308';
              ctx.beginPath();
              ctx.ellipse(0, 0, 35, 20, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = '#854d0e';
              ctx.lineWidth = 2;
              ctx.stroke();
              
              // Rotating Turret Body
              ctx.fillStyle = '#facc15';
              ctx.beginPath();
              ctx.roundRect(-20, -15, 40, 25, 5);
              ctx.fill();
              ctx.stroke();

              // Triple Barrels
              ctx.fillStyle = '#ca8a04';
              const barrelLength = 30;
              const barrelWidth = 6;
              const spacing = 10;
              
              // Center Barrel
              ctx.fillRect(-barrelWidth/2, -35, barrelWidth, barrelLength);
              // Left Barrel
              ctx.fillRect(-barrelWidth/2 - spacing, -32, barrelWidth, barrelLength);
              // Right Barrel
              ctx.fillRect(-barrelWidth/2 + spacing, -32, barrelWidth, barrelLength);

              // Barrel details
              ctx.fillStyle = '#854d0e';
              ctx.fillRect(-barrelWidth/2, -35, barrelWidth, 5);
              ctx.fillRect(-barrelWidth/2 - spacing, -32, barrelWidth, 5);
              ctx.fillRect(-barrelWidth/2 + spacing, -32, barrelWidth, 5);

              ctx.restore();
            }
          });

          // Check Win/Loss
          if (score >= winScore) {
            setGameState('win');
          }
          if (entitiesRef.current.turrets.every(t => !t.active)) {
            setGameState('gameover');
          }
        }
      }

      animationFrameId = requestAnimationFrame(loop);
    };

    animationFrameId = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', resize);
    };
  }, [gameState, score, ammo, isPaused]);

  return (
    <div 
      className="relative w-full h-screen bg-black overflow-hidden font-sans text-white select-none"
      style={{
        backgroundImage: 'url("https://images.unsplash.com/photo-1462331940025-496dfbfc7564?auto=format&fit=crop&w=1920&q=80")',
        backgroundSize: 'cover',
        backgroundPosition: 'center'
      }}
      onClick={() => {
        if (audioRef.current && !isMuted) {
          audioRef.current.play().catch(() => {});
        }
      }}
    >
      {/* Background Stars */}
      <div className="absolute inset-0 pointer-events-none opacity-20">
        {[...Array(50)].map((_, i) => (
          <div 
            key={i}
            className="absolute bg-white rounded-full"
            style={{
              width: Math.random() * 2 + 'px',
              height: Math.random() * 2 + 'px',
              top: Math.random() * 100 + '%',
              left: Math.random() * 100 + '%',
            }}
          />
        ))}
      </div>

      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-crosshair"
        onClick={handleCanvasClick}
        onTouchStart={handleCanvasClick}
      />

      <audio
        ref={audioRef}
        src="https://upload.wikimedia.org/wikipedia/commons/4/4c/Mars%2C_the_Bringer_of_War.ogg"
        loop
        muted={isMuted}
        crossOrigin="anonymous"
      />

      {/* HUD */}
      <div className="absolute top-0 left-0 w-full p-4 flex justify-between items-start pointer-events-none">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 bg-black/50 backdrop-blur-md border border-white/10 px-4 py-2 rounded-xl">
              <Trophy className="w-5 h-5 text-yellow-500" />
              <span className="text-xl font-bold tracking-tighter">
                {t.score}: <span className="text-yellow-500">{score}</span> / {winScore}
              </span>
            </div>
            
            {defenseCards > 0 && (
              <motion.button
                initial={{ scale: 0, x: -20 }}
                animate={{ scale: 1, x: 0 }}
                onClick={useDefenseCard}
                className="pointer-events-auto bg-yellow-600 hover:bg-yellow-500 text-white px-4 py-2 rounded-xl flex items-center gap-2 shadow-lg shadow-yellow-500/20 border border-yellow-400/30 font-bold text-sm"
              >
                <Shield className="w-4 h-4" />
                {t.useCard} ({defenseCards})
              </motion.button>
            )}
            
            {gameState === 'playing' && (
              <div className="bg-black/50 backdrop-blur-md border border-white/10 px-3 py-1 rounded-lg flex items-center gap-2">
                <div className="w-24 h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-yellow-400 transition-all duration-100" 
                    style={{ width: `${(cardTimer / CARD_INTERVAL) * 100}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold opacity-50 uppercase">{t.defenseCard}</span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1 max-w-[300px]">
            {(ammo as any).map((val: number, i: number) => (
              <div key={i} className="bg-black/50 backdrop-blur-md border border-white/10 px-2 py-0.5 rounded-md flex flex-col items-center min-w-[32px]">
                <span className="text-[8px] uppercase opacity-50 font-bold">#{i+1}</span>
                <span className={`text-[10px] font-mono ${val === 0 ? 'text-red-500 animate-pulse' : 'text-emerald-400'}`}>
                  {val}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-2 pointer-events-auto">
          {gameState === 'playing' && (
            <button 
              onClick={() => setIsPaused(true)}
              className="bg-red-500/20 hover:bg-red-500/40 px-3 py-1 rounded-full text-xs transition-colors border border-red-500/30 flex items-center gap-2 font-bold"
            >
              {t.exit}
            </button>
          )}
          <button 
            onClick={() => {
              setIsMuted(!isMuted);
              if (audioRef.current) {
                if (isMuted) audioRef.current.play().catch(() => {});
                else audioRef.current.pause();
              }
            }}
            className="bg-white/10 hover:bg-white/20 px-3 py-1 rounded-full text-xs transition-colors border border-white/10 flex items-center gap-2"
          >
            {isMuted ? '🔇' : '🔊'}
          </button>
          <button 
            onClick={() => setLanguage(l => l === 'zh' ? 'en' : 'zh')}
            className="bg-white/10 hover:bg-white/20 px-3 py-1 rounded-full text-xs transition-colors border border-white/10"
          >
            {language === 'zh' ? 'English' : '中文'}
          </button>
        </div>
      </div>

      {/* Pause/Exit Overlay */}
      <AnimatePresence>
        {isPaused && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center p-6 z-50"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="max-w-xs w-full bg-zinc-900 border border-white/10 rounded-3xl p-8 text-center shadow-2xl"
            >
              <h2 className="text-2xl font-black tracking-tighter mb-6 uppercase italic">
                {t.quitConfirm}
              </h2>
              <div className="flex flex-col gap-3">
                <button 
                  onClick={() => setIsPaused(false)}
                  className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold py-4 rounded-2xl transition-all transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  {t.resume}
                </button>
                <button 
                  onClick={() => {
                    setIsPaused(false);
                    setGameState('menu');
                  }}
                  className="w-full bg-zinc-800 hover:bg-zinc-700 text-white font-bold py-4 rounded-2xl transition-all transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  {t.menu}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Overlays */}
      <AnimatePresence>
        {gameState !== 'playing' && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-xl flex items-center justify-center p-6"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="max-w-md w-full bg-zinc-900 border border-white/10 rounded-3xl p-8 text-center shadow-2xl"
            >
              {gameState === 'menu' && (
                <>
                  <div className="mb-6 flex justify-center">
                    <div className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center">
                      <Shield className="w-10 h-10 text-emerald-500" />
                    </div>
                  </div>
                  <h1 className="text-4xl font-black tracking-tighter mb-2 italic uppercase">
                    {t.title}
                  </h1>
                  
                  <div className="mb-8">
                    <p className="text-xs uppercase tracking-widest opacity-50 mb-3 font-bold">{t.difficulty}</p>
                    <div className="flex flex-col gap-2">
                      {[1, 2, 3].map((d) => (
                        <button
                          key={d}
                          onClick={() => setDifficulty(d as 1 | 2 | 3)}
                          className={`py-2 px-4 rounded-xl border transition-all text-sm font-bold ${
                            difficulty === d 
                              ? 'bg-emerald-500 border-emerald-500 text-black' 
                              : 'bg-white/5 border-white/10 text-white hover:bg-white/10'
                          }`}
                        >
                          {(t as any)[`d${d}`]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="text-zinc-400 mb-8 leading-relaxed">
                    {t.objective}<br/>
                    <span className="text-xs opacity-50">{t.controls}</span>
                  </p>
                  <button 
                    onClick={() => {
                      initGame();
                    }}
                    className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold py-4 rounded-2xl transition-all transform hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
                  >
                    <Target className="w-5 h-5" />
                    {t.start}
                  </button>
                </>
              )}

              {gameState === 'win' && (
                <>
                  <div className="mb-6 flex justify-center">
                    <div className="w-20 h-20 bg-yellow-500/20 rounded-full flex items-center justify-center">
                      <Trophy className="w-10 h-10 text-yellow-500" />
                    </div>
                  </div>
                  <h2 className="text-4xl font-black tracking-tighter mb-2 text-yellow-500">
                    {t.win}
                  </h2>
                  <p className="text-zinc-400 mb-8">
                    {t.score}: <span className="text-white font-bold">{score}</span>
                  </p>
                  <div className="flex flex-col gap-3">
                    <button 
                      onClick={initGame}
                      className="w-full bg-white text-black font-bold py-4 rounded-2xl transition-all transform hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
                    >
                      <RotateCcw className="w-5 h-5" />
                      {t.restart}
                    </button>
                    <button 
                      onClick={() => setGameState('menu')}
                      className="w-full bg-zinc-800 hover:bg-zinc-700 text-white font-bold py-4 rounded-2xl transition-all transform hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
                    >
                      {t.menu}
                    </button>
                  </div>
                </>
              )}

              {gameState === 'gameover' && (
                <>
                  <div className="mb-6 flex justify-center">
                    <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center">
                      <AlertTriangle className="w-10 h-10 text-red-500" />
                    </div>
                  </div>
                  <h2 className="text-4xl font-black tracking-tighter mb-2 text-red-500">
                    {t.lose}
                  </h2>
                  <p className="text-zinc-400 mb-8">
                    {t.score}: <span className="text-white font-bold">{score}</span>
                  </p>
                  <div className="flex flex-col gap-3">
                    <button 
                      onClick={initGame}
                      className="w-full bg-red-500 hover:bg-red-400 text-white font-bold py-4 rounded-2xl transition-all transform hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
                    >
                      <RotateCcw className="w-5 h-5" />
                      {t.restart}
                    </button>
                    <button 
                      onClick={() => setGameState('menu')}
                      className="w-full bg-zinc-800 hover:bg-zinc-700 text-white font-bold py-4 rounded-2xl transition-all transform hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
                    >
                      {t.menu}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Footer Info */}
      <div className="absolute bottom-4 left-0 w-full text-center pointer-events-none opacity-30 text-[10px] uppercase tracking-[0.2em]">
        MEIJIA Nova Defense System v1.0 // Operational
      </div>
    </div>
  );
}
