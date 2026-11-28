import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { voiceEngine } from './audio/voiceEngine';
import { CharactersModal } from './components/CharactersModal';
import { DailyRewardsModal } from './components/DailyRewardsModal';
import { GameCanvas } from './components/GameCanvas';
import { GameHUD } from './components/GameHUD';
import { GameOverModal } from './components/GameOverModal';
import { IntroOverlay } from './components/IntroOverlay';
import { MainMenu } from './components/MainMenu';
import { MissionsModal } from './components/MissionsModal';
import { SettingsModal } from './components/SettingsModal';
import { ShopModal } from './components/ShopModal';
import { DAILY_REWARDS, MISSIONS, POWERUP_UPGRADES, SHOP_ITEMS } from './data/gameData';
import { GameEngine, RunSummary } from './three/GameEngine';
import { CharacterId, GameSettings, GiveawayEntry, HudSnapshot, SaveData } from './types/game';
import {
  canClaimDailyReward,
  createDefaultSave,
  getNextDailyRewardIndex,
  getTodayKey,
  loadSaveData,
  saveGameData,
} from './utils/storage';

type ActiveModal = 'none' | 'characters' | 'shop' | 'missions' | 'daily' | 'settings';

const INITIAL_HUD: HudSnapshot = {
  phase: 'menu',
  introStage: 'sleeping',
  introShowLogo: false,
  distance: 0,
  score: 0,
  runCoins: 0,
  multiplier: 1,
  speed: 19,
  magnetTime: 0,
  magnetMax: 8,
  shieldActive: false,
  shieldTime: 0,
  shieldMax: 10,
  boostTime: 0,
  boostMax: 5,
  surfboardTime: 0,
  surfboardMax: 14,
  copProximity: 0.8,
  copSpeech: null,
  charReplySpeech: null,
  stumbleWarning: false,
  event10kStage: 'inactive',
  event10kSpeaker: null,
  event10kSubtitle: null,
  showPrizeSignup: false,
  runJumps: 0,
  runEscapes: 0,
  crashReason: '',
  newHighScore: false,
  canReviveWithAd: true,
};

export default function App() {
  const [save, setSave] = useState<SaveData>(() => loadSaveData());
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [runSummary, setRunSummary] = useState<RunSummary | null>(null);

  const engineRef = useRef<GameEngine | null>(null);

  useEffect(() => {
    saveGameData(save);
  }, [save]);

  const handleEngineReady = useCallback((engine: GameEngine) => {
    engineRef.current = engine;
  }, []);

  const handleIntroComplete = useCallback(() => {
    setSave((prev) => ({ ...prev, hasSeenIntro: true }));
  }, []);

  const handlePlay = useCallback(() => {
    soundEngine.playClick();
    setActiveModal('none');
    setRunSummary(null);
    engineRef.current?.startRun();
  }, []);

  const handleRunEnd = useCallback((summary: RunSummary) => {
    setRunSummary(summary);
    setSave((prev) => ({
      ...prev,
      coins: prev.coins + summary.coins,
      highScore: Math.max(prev.highScore, summary.score),
      bestDistance: Math.max(prev.bestDistance, summary.distance),
      totalRuns: prev.totalRuns + 1,
      totalCoinsCollected: prev.totalCoinsCollected + summary.coins,
      totalJumps: prev.totalJumps + summary.jumps,
      totalEscapes: prev.totalEscapes + summary.escapes,
      reached10k: prev.reached10k || summary.reached10k,
    }));
  }, []);

  const handle10kReached = useCallback(() => {
    setSave((prev) => ({ ...prev, reached10k: true }));
  }, []);

  const handleUseSurfboard = useCallback(() => {
    if (!engineRef.current) return;
    const used = engineRef.current.activateSurfboard();
    if (used) {
      setSave((prev) => ({
        ...prev,
        surfboardStock: Math.max(0, prev.surfboardStock - 1),
      }));
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    setSave((prev) => {
      const currentlyMuted =
        !prev.settings.sfxEnabled && !prev.settings.musicEnabled && !prev.settings.voiceEnabled;
      const next = currentlyMuted;
      return {
        ...prev,
        settings: {
          ...prev.settings,
          sfxEnabled: next,
          musicEnabled: next,
          voiceEnabled: next,
        },
      };
    });
  }, []);

  const handlePreviewCharacter = useCallback((id: CharacterId | null, special = false) => {
    engineRef.current?.setPreviewCharacter(id, special);
  }, []);

  const handleSelectCharacter = useCallback((id: CharacterId) => {
    soundEngine.playClick();
    soundEngine.playCharacterReaction(id);
    voiceEngine.speakJump(id);
    setSave((prev) => ({ ...prev, equippedCharacter: id }));
  }, []);

  const handleUnlockCharacter = useCallback((id: CharacterId) => {
    soundEngine.playRewardClaim();
    soundEngine.playCharacterReaction(id);
    setSave((prev) => ({
      ...prev,
      unlockedCharacters: { ...prev.unlockedCharacters, [id]: true },
      equippedCharacter: id,
    }));
  }, []);

  const handleBuyOrEquipItem = useCallback((itemId: string) => {
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return;

    setSave((prev) => {
      const owned = prev.ownedItems.includes(item.id);
      if (!owned && prev.coins < item.price) return prev;

      soundEngine.playClick();
      if (!owned) soundEngine.playRewardClaim();

      const nextCoins = owned ? prev.coins : prev.coins - item.price;
      const nextOwned = owned ? prev.ownedItems : [...prev.ownedItems, item.id];

      return {
        ...prev,
        coins: nextCoins,
        ownedItems: nextOwned,
        equippedSkin: item.category === 'skins' ? item.id : prev.equippedSkin,
        equippedHat: item.category === 'hats' ? item.id : prev.equippedHat,
        equippedSurfboard: item.category === 'surfboards' ? item.id : prev.equippedSurfboard,
        equippedTrail: item.category === 'trails' ? item.id : prev.equippedTrail,
      };
    });
  }, []);

  const handleUpgradePowerup = useCallback(
    (id: 'magnet' | 'shield' | 'boost' | 'multiplier') => {
      const cfg = POWERUP_UPGRADES.find((p) => p.id === id);
      if (!cfg) return;
      setSave((prev) => {
        const lvl = prev.powerupLevels[id];
        if (lvl >= cfg.maxLevel) return prev;
        const price = cfg.basePrice + (lvl - 1) * cfg.priceStep;
        if (prev.coins < price) return prev;
        soundEngine.playRewardClaim();
        return {
          ...prev,
          coins: prev.coins - price,
          powerupLevels: { ...prev.powerupLevels, [id]: lvl + 1 },
        };
      });
    },
    []
  );

  const handleBuySurfboardPack = useCallback(() => {
    setSave((prev) => {
      if (prev.coins < 75) return prev;
      soundEngine.playRewardClaim();
      return {
        ...prev,
        coins: prev.coins - 75,
        surfboardStock: prev.surfboardStock + 1,
      };
    });
  }, []);

  const handleClaimMission = useCallback((missionId: string) => {
    const mission = MISSIONS.find((m) => m.id === missionId);
    if (!mission) return;
    soundEngine.playRewardClaim();
    setSave((prev) => {
      if (prev.claimedMissions.includes(missionId)) return prev;
      return {
        ...prev,
        coins: prev.coins + mission.rewardCoins,
        claimedMissions: [...prev.claimedMissions, missionId],
      };
    });
  }, []);

  const handleClaimDaily = useCallback(() => {
    setSave((prev) => {
      if (!canClaimDailyReward(prev)) return prev;
      const idx = getNextDailyRewardIndex(prev);
      const reward = DAILY_REWARDS[idx];
      soundEngine.playRewardClaim();
      const nextOwned = reward.unlockItemId
        ? Array.from(new Set([...prev.ownedItems, reward.unlockItemId]))
        : prev.ownedItems;

      return {
        ...prev,
        coins: prev.coins + reward.coins,
        surfboardStock: prev.surfboardStock + reward.surfboards,
        ownedItems: nextOwned,
        dailyLastClaimDayKey: getTodayKey(),
        dailyStreak: prev.dailyStreak + 1,
      };
    });
  }, []);

  const handleUpdateSettings = useCallback((partial: Partial<GameSettings>) => {
    setSave((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...partial },
    }));
  }, []);

  const handleReplayIntro = useCallback(() => {
    soundEngine.playClick();
    setActiveModal('none');
    setRunSummary(null);
    engineRef.current?.startIntro(true);
  }, []);

  const handleUnlockAllDev = useCallback(() => {
    soundEngine.playRewardClaim();
    setSave((prev) => ({
      ...prev,
      coins: prev.coins + 2000,
      unlockedCharacters: { goat: true, messi: true, ronaldo: true, speed: true },
    }));
  }, []);

  const handleResetProgress = useCallback(() => {
    soundEngine.playClick();
    const fresh = createDefaultSave();
    setSave(fresh);
    saveGameData(fresh);
  }, []);

  const handleReviveWithAd = useCallback(() => {
    setRunSummary(null);
    engineRef.current?.reviveAfterAd();
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* Isolated 3D WebGL Game Canvas */}
      <GameCanvas
        save={save}
        onEngineReady={handleEngineReady}
        onHudUpdate={setHud}
        onRunEnd={handleRunEnd}
        on10kReached={handle10kReached}
        onIntroComplete={handleIntroComplete}
        onUseSurfboard={handleUseSurfboard}
      />

      {/* Opening Intro Animation Overlay */}
      {hud.phase === 'intro' && (
        <IntroOverlay
          stage={hud.introStage}
          showLogo={hud.introShowLogo}
          onSkip={() => {
            soundEngine.playClick();
            engineRef.current?.skipIntro();
          }}
        />
      )}

      {/* Main Menu Overlay */}
      {hud.phase === 'menu' && activeModal !== 'characters' && (
        <MainMenu
          save={save}
          onPlay={handlePlay}
          onOpenCharacters={() => {
            soundEngine.playClick();
            setActiveModal('characters');
          }}
          onOpenShop={() => {
            soundEngine.playClick();
            setActiveModal('shop');
          }}
          onOpenMissions={() => {
            soundEngine.playClick();
            setActiveModal('missions');
          }}
          onOpenDaily={() => {
            soundEngine.playClick();
            setActiveModal('daily');
          }}
          onOpenSettings={() => {
            soundEngine.playClick();
            setActiveModal('settings');
          }}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* Active Gameplay & 10,000m Grand Prize Vault HUD */}
      {(hud.phase === 'playing' || hud.phase === 'paused' || hud.phase === 'event10k') && (
        <GameHUD
          hud={hud}
          save={save}
          onPause={() => {
            soundEngine.playClick();
            engineRef.current?.pauseGame();
          }}
          onResume={() => {
            soundEngine.playClick();
            engineRef.current?.resumeGame();
          }}
          onQuitToMenu={() => {
            soundEngine.playClick();
            setRunSummary(null);
            engineRef.current?.returnToMenu();
          }}
          onToggleMute={handleToggleMute}
          onUseSurfboard={handleUseSurfboard}
          onSubmitGiveaway={(entry: GiveawayEntry) =>
            setSave((prev) => ({ ...prev, giveawayEntry: entry }))
          }
          onContinue10k={(bonusCoins) => {
            soundEngine.playClick();
            engineRef.current?.continueAfter10k(bonusCoins);
          }}
          onFinish10k={(bonusCoins) => {
            soundEngine.playClick();
            engineRef.current?.finishAfter10k(bonusCoins);
          }}
        />
      )}

      {/* Game Over Summary */}
      {hud.phase === 'gameover' && runSummary && (
        <GameOverModal
          summary={runSummary}
          highScore={save.highScore}
          characterId={save.equippedCharacter}
          onReviveWithAd={handleReviveWithAd}
          onPlayAgain={handlePlay}
          onMainMenu={() => {
            soundEngine.playClick();
            setRunSummary(null);
            engineRef.current?.returnToMenu();
          }}
        />
      )}

      {/* Feature Modals */}
      {activeModal === 'characters' && (
        <CharactersModal
          save={save}
          onPreviewCharacter={handlePreviewCharacter}
          onSelectCharacter={handleSelectCharacter}
          onUnlockCharacter={handleUnlockCharacter}
          onClose={() => {
            soundEngine.playClick();
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'shop' && (
        <ShopModal
          save={save}
          onBuyOrEquipItem={handleBuyOrEquipItem}
          onUpgradePowerup={handleUpgradePowerup}
          onBuySurfboardPack={handleBuySurfboardPack}
          onClose={() => {
            soundEngine.playClick();
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'missions' && (
        <MissionsModal
          save={save}
          onClaimMission={handleClaimMission}
          onClose={() => {
            soundEngine.playClick();
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'daily' && (
        <DailyRewardsModal
          save={save}
          onClaimDaily={handleClaimDaily}
          onClose={() => {
            soundEngine.playClick();
            setActiveModal('none');
          }}
        />
      )}

      {activeModal === 'settings' && (
        <SettingsModal
          save={save}
          onUpdateSettings={handleUpdateSettings}
          onReplayIntro={handleReplayIntro}
          onUnlockAllDev={handleUnlockAllDev}
          onResetProgress={handleResetProgress}
          onClose={() => {
            soundEngine.playClick();
            setActiveModal('none');
          }}
        />
      )}
    </div>
  );
}
