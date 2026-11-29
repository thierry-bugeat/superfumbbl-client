import { MOVE_SQUARE_MS } from '@fumbbl40k/ffb-pitch3d';

/** Durée d'une commande à l'écran. C'est aussi la durée d'une case : la suivante part sans arrêt. */
export const STEP_MS = MOVE_SQUARE_MS;
/**
 * La case d'après est accrochée avant le pied posé. Le direct peut livrer
 * cette case pendant l'attente : on réessaie un peu avant l'échéance.
 */
export const CHAIN_LEAD_MS = 80;
/** Au-delà, on saute à la dernière commande au lieu d'animer chacune. */
export const LIVE_CATCHUP_LIMIT = 24;

/**
 * Cadence du direct : les commandes déjà reçues sont montrées une par une,
 * espacées du pas de marche, sans tenir compte de la rafale du socket.
 * La page fournit les lectures et l'affichage ; ce module possède l'horloge.
 */
export function createLiveFollow(page: {
  /** Commandes reçues pas encore montrées. */
  behind(): number;
  stepForward(): Promise<void>;
  jumpToLatest(): Promise<void>;
  isPlaying(): boolean;
  seedUpcomingStep(): void;
}): {
  start(): void;
  stop(): void;
  following(): boolean;
  kick(): void;
  /** Suit ou non, sans lancer la boucle et sans changer la génération. */
  setFollowing(on: boolean): void;
  /** Invalide la boucle en cours et renvoie la nouvelle génération. */
  bump(): number;
  generation(): number;
} {
  let followingLive = false;
  let followGeneration = 0;
  let catchingUp = false;

  function stop(): void {
    followingLive = false;
    followGeneration += 1;
  }

  function start(): void {
    followingLive = true;
    kick();
  }

  /** Une seule boucle à la fois : les salves du socket arrivent plus vite qu'elle. */
  function kick(): void {
    void runCatchUp();
  }

  async function runCatchUp(): Promise<void> {
    if (catchingUp) return;
    catchingUp = true;
    try {
      await catchUp(followGeneration);
    } finally {
      catchingUp = false;
    }
  }

  function delay(ms: number): Promise<void> {
    return new Promise((resolve) => { setTimeout(resolve, ms); });
  }

  async function catchUp(generation: number): Promise<void> {
    let due = performance.now();
    while (generation === followGeneration && followingLive && !page.isPlaying()) {
      const behind = page.behind();
      if (behind <= 0) return;
      if (behind > LIVE_CATCHUP_LIMIT) {
        await page.jumpToLatest();
        return;
      }
      await page.stepForward();
      if (generation !== followGeneration || !followingLive || page.isPlaying()) return;
      // Le serveur pousse les cases d'un déplacement en rafale. On les espace du pas de marche.
      // La case d'après est déjà sur le trajet : arriver au centre ne coupe pas le pas.
      due += STEP_MS;
      const now = performance.now();
      if (due <= now) {
        due = now;
        page.seedUpcomingStep();
        continue;
      }
      const leadWait = due - CHAIN_LEAD_MS - now;
      if (leadWait > 0) await delay(leadWait);
      if (generation !== followGeneration || !followingLive || page.isPlaying()) return;
      page.seedUpcomingStep();
      const rest = due - performance.now();
      if (rest > 0) await delay(rest);
    }
  }

  return {
    start,
    stop,
    following: () => followingLive,
    kick,
    setFollowing(on: boolean): void { followingLive = on; },
    bump(): number {
      followGeneration += 1;
      return followGeneration;
    },
    generation: () => followGeneration,
  };
}
