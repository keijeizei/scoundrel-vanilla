/* CLASSES */
class Card {
  constructor(suit, value) {
    this.suit = suit;
    this.value = value;
  }

  getTitle() {
    return `${faceValuesNames[this.value]} of ${capitalizeFirstLetter(
      this.suit
    )}s`;
  }

  getDescription() {
    switch (this.suit) {
      case "spade":
      case "club":
        if (state.weapon) {
          return `Deals ${highlight(this.value, "damage")} damage. Weapon needs at least ${highlight(this.value + 1, "durability")} durability to be used. Reduces weapon durability to ${highlight(this.value, "durability")}.`;
        }
        return `Deals ${highlight(this.value, "damage")} damage.`;
      case "diamond":
        return `Deals ${highlight(this.value, "attack")} attack to a monster. Durability will be reduced when used with a monster.`;
      case "heart":
        return `Restores up to ${highlight(this.value, "health")} health. Potions can only be used once per room.`;
    }
  }

  getType() {
    switch (this.suit) {
      case "spade":
      case "club":
        return "monster";
      case "diamond":
        return "weapon";
      case "heart":
        return "potion";
    }
  }

  toCardFace() {
    return `${faceValues[this.value] || this.value}\n${suitsNames[this.suit]}`;
  }
}

class Weapon extends Card {
  constructor(suit, value, isEquipped) {
    super(suit, value);
    this.isEquipped = isEquipped;
    this.durability = MAX_WEAPON_DURABILITY;
  }

  getDescription() {
    return `Weapon with ${highlight(this.value, "attack")} attack. Current durability is ${highlight(this.durability, "durability")}.`;
  }
}

class DeadMonster extends Card {
  constructor(suit, value) {
    super(suit, value);
  }

  getType() {
    return "dead monster";
  }
}

/* STATE MANAGER */
function createState(initialState = {}) {
  const listeners = new Map();

  const notify = (key, value) => {
    if (listeners.has(key)) {
      listeners.get(key).forEach((fn) => fn(value));
    }
  };

  const state = new Proxy(
    { ...initialState },
    {
      get(target, key) {
        return target[key];
      },
      set(target, key, value) {
        if (target[key] !== value) {
          target[key] = value;
          notify(key, value);
        }
        return true;
      },
    }
  );

  state.subscribe = function (key, callback) {
    if (!listeners.has(key)) {
      listeners.set(key, new Set());
    }
    listeners.get(key).add(callback);
    return () => listeners.get(key).delete(callback);
  };

  return state;
}

/* CONSTANTS */
const suits = ["spade", "club", "heart", "diamond"];
const faceValues = {
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};
const suitsNames = {
  spade: "♠",
  club: "♣",
  heart: "♥",
  diamond: "♦",
};
const faceValuesNames = {
  2: "Two",
  3: "Three",
  4: "Four",
  5: "Five",
  6: "Six",
  7: "Seven",
  8: "Eight",
  9: "Nine",
  10: "Ten",
  11: "Jack",
  12: "Queen",
  13: "King",
  14: "Ace",
};
const MAX_WEAPON_DURABILITY = 15;
const MAX_HEALTH = 20;
const BASE_MONSTERS = 26;
const ROOM_SIZE = 4;
const DEAL_DURATION = 380;
const DEAL_STAGGER = 90;
const EQUIP_DURATION = 420;
const POTION_DURATION = 480;
const OVERLAP_MARGIN_MAP = [
  1, 1, 1, -1, -24, -36, -43, -48, -52, -55, -57, -59,
];
const MAX_OVERLAP_MARGIN = -60;
const CARD_ASSET_PATHS = suits.flatMap((suit) =>
  Array.from({ length: 13 }, (_, i) => `assets/deck/${suit}-${i + 2}.png`)
);
const OTHER_ASSET_PATHS = ["assets/d20.png", "assets/settings.png"];

// Keep strong references to preloaded images so the browser retains their
// decoded bitmaps; otherwise CSS backgrounds can need decoding again later.
const preloadedImages = new Map();

/* UI ELEMENTS */
const healthEl = document.getElementById("health");
const cardCounterEl = document.getElementById("card-counter");
const promptEl = document.getElementById("prompt");
const scoreEl = document.getElementById("score");
const restartButtonEl = document.getElementById("restart-button");

const weaponEl = document.getElementById("weapon");
const dividerEl = document.getElementById("divider");
const weaponMonstersEl = document.getElementById("weapon-monsters");

const cardDetails = document.getElementById("card-details");
const cardNameEl = document.getElementById("card-name");
const cardTypeEl = document.getElementById("card-type");
const cardDescriptionEl = document.getElementById("card-description");
const cardPrimaryActionEl = document.getElementById("primary-action");
const cardSecondaryActionEl = document.getElementById("secondary-action");

const roomEl = document.getElementById("room");
const deckContentsEl = document.getElementById("deck-contents");
const logEl = document.getElementById("log");
const logHistoryToggleEl = document.getElementById("log-history-toggle");
const runBtn = document.getElementById("run-button");

const settingsBtn = document.getElementById("settings");
const easyModeEl = document.getElementById("easy-mode-toggle");
const textOnlyEl = document.getElementById("text-only-toggle");
const deckContentsToggleEl = document.getElementById("deck-contents-toggle");

const restartButtonSettingsEl = document.getElementById(
  "restart-button-settings"
);
const closeModalBtn = document.getElementById("close-modal-button");
const modalEl = document.getElementById("modal-overlay");

/* GAME SETTINGS */
let easyMode = false;

const settings = createState({});
settings.textOnlyCards = false;
settings.showDeckContents = false;

/* GAME STATE */
const state = createState({});

let remainingMonsters = BASE_MONSTERS;
let canDrinkPotion = true;
let lastCardPlayed = null;
let lastPotionHadNoEffect = false;
let particleInterval = null;
let dealingSlots = new Set();
let activeDeals = [];
let dealGeneration = 0;
let activeEquipAnimation = null;
let activePotionAnimation = null;
let activeDissolves = [];
let fadingDeadMonster = null;
let isLogHistoryExpanded = false;

/* UTILITY FUNCTIONS */
function capitalizeFirstLetter(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Wraps a stat or card name in styled markup for descriptions and logs.
 * Callers only pass hardcoded strings and numbers (no user input).
 * @param {number|string} value
 * @param {string} type - "damage" | "durability" | "health" | "attack" | "name"
 * @param {string} [extraClass] - Optional extra class, e.g. a card suit
 * @returns {string}
 */
function highlight(value, type, extraClass = "") {
  const className = extraClass ? ` ${extraClass}` : "";
  return `<strong class="highlight-${type}${className}">${value}</strong>`;
}

function getHealthGlowColor(health) {
  const hue = (health / 20) * 120 - 20;
  return `hsl(${hue}, 100%, 50%)`;
}

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function spawnParticle() {
  const particle = document.createElement("div");
  particle.classList.add("health-particle");
  particle.style.left = `${Math.random() * 72}px`;
  particle.style.top = `${50 + Math.random() * 20}px`;
  healthEl.appendChild(particle);
  setTimeout(() => particle.remove(), 1000);
}

function startHealthParticles() {
  if (particleInterval) return;
  spawnParticle();
  particleInterval = setInterval(spawnParticle, 250);
}

function stopHealthParticles() {
  if (particleInterval) {
    clearInterval(particleInterval);
    particleInterval = null;
  }
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Cancels any in-flight deal animations and clears their temporary elements.
 */
function cancelDealAnimations() {
  dealGeneration++;
  dealingSlots.clear();
  const deals = activeDeals;
  activeDeals = [];
  deals.forEach(({ animation, flyingCard }) => {
    animation.cancel();
    flyingCard.remove();
  });
}

/**
 * Cancels any in-flight weapon equip animation and restores the real weapon card.
 */
function cancelEquipAnimation() {
  if (!activeEquipAnimation) return;
  activeEquipAnimation.animation.cancel();
}

/**
 * Cancels any in-flight potion animation and removes its temporary card.
 */
function cancelPotionAnimation() {
  if (!activePotionAnimation) return;
  activePotionAnimation.animation.cancel();
}

/**
 * Removes any in-flight burning dissolve overlays and ember sparks.
 */
function cancelDissolveAnimations() {
  activeDissolves.forEach((el) => {
    el.getAnimations().forEach((animation) => animation.cancel());
    el.remove();
  });
  activeDissolves = [];
}

/**
 * Spawns a few ember sparks rising off a burning card.
 * @param {DOMRect} rect - The burning card's bounding box
 */
function spawnBurnEmbers(rect) {
  for (let i = 0; i < 10; i++) {
    const ember = document.createElement("div");
    ember.classList.add("burn-ember");

    const xFraction = Math.random();
    const yFraction = Math.random();
    const size = 2 + Math.random() * 3;
    ember.style.left = `${rect.left + xFraction * rect.width}px`;
    ember.style.top = `${rect.top + yFraction * rect.height}px`;
    ember.style.width = `${size}px`;
    ember.style.height = `${size}px`;
    document.body.appendChild(ember);
    activeDissolves.push(ember);

    const drift = (Math.random() - 0.5) * 20;
    const rise = 25 + Math.random() * 45;
    const animation = ember.animate(
      [
        { opacity: 0, transform: "translate(0, 0) scale(0.6)" },
        { opacity: 1, offset: 0.15 },
        {
          opacity: 0,
          transform: `translate(${drift}px, ${-rise}px) scale(0.3)`,
        },
      ],
      {
        duration: 400 + Math.random() * 300,
        delay: yFraction * 350,
        easing: "ease-out",
        fill: "both",
      }
    );

    animation.onfinish = () => {
      ember.remove();
      activeDissolves = activeDissolves.filter((el) => el !== ember);
    };
  }
}

/**
 * Dissolves a defeated monster card from top to bottom using a fixed-position
 * clone, so clearing the room slot cannot interrupt it.
 * @param {Card} card - The monster card to dissolve
 */
function dissolveMonsterCard(card) {
  if (prefersReducedMotion()) return;

  const slotIndex = state.currentRoom.indexOf(card);
  const slotEl = slotIndex !== -1 ? roomEl.children[slotIndex] : null;
  if (!slotEl) return;

  const rect = slotEl.getBoundingClientRect();
  const ghost = slotEl.cloneNode(true);
  ghost.classList.remove("deal-pending", "deal-reveal");
  ghost.classList.add("dissolving");
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: "999",
  });
  document.body.appendChild(ghost);
  activeDissolves.push(ghost);
  spawnBurnEmbers(rect);

  ghost.addEventListener(
    "animationend",
    () => {
      ghost.remove();
      activeDissolves = activeDissolves.filter((el) => el !== ghost);
    },
    { once: true }
  );
}

/* INITIALIZATION FUNCTIONS */
/**
 * Loads and decodes an image so it can be painted without delay.
 * Resolves even on failure so a missing asset never blocks the game.
 */
function preloadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().catch(() => {}).finally(resolve);
      } else {
        resolve();
      }
    };
    img.onerror = () => {
      preloadedImages.delete(src);
      resolve();
    };
    img.src = src;
    preloadedImages.set(src, img);
  });
}

/**
 * Preloads and decodes every card and UI asset up front.
 */
function preloadAssets() {
  return Promise.all(
    [...CARD_ASSET_PATHS, ...OTHER_ASSET_PATHS].map(preloadImage)
  );
}

function initializeGame() {
  console.log("Easy mode:", easyMode);
  cancelDealAnimations();
  cancelEquipAnimation();
  cancelPotionAnimation();
  cancelDissolveAnimations();
  fadingDeadMonster = null;

  // game state
  state.health = MAX_HEALTH;
  state.deck = [];
  state.currentRoom = [];
  state.weapon = null;
  state.weaponChain = [];
  state.logs = "";
  isLogHistoryExpanded = false;
  state.canRun = true;
  state.isGameOver = false;
  state.didWin = null;
  state.selectedObject = null;
  remainingMonsters = BASE_MONSTERS;
  canDrinkPotion = true;
  lastCardPlayed = null;
  lastPotionHadNoEffect = false;
  healthEl.classList.remove("potion-used");
  stopHealthParticles();

  buildDeck();
  drawRoom();
}

/**
 * Populates the deck with cards
 */
function buildDeck() {
  let deck = [];

  for (let i = 2; i <= 14; i++) {
    for (let suit of suits) {
      if (suit === "heart" && (i <= 10 || easyMode)) {
        deck.push(new Card(suit, i));
      } else if (suit === "diamond" && (i <= 10 || easyMode)) {
        deck.push(new Card(suit, i));
      } else if (suit === "spade" || suit === "club") {
        deck.push(new Card(suit, i));
      }
    }
  }
  state.deck = shuffle(deck);
}

/**
 * Draws the room cards from the deck
 */
function drawRoom() {
  const nextRoom = state.deck.slice(0, ROOM_SIZE);
  state.deck = state.deck.slice(ROOM_SIZE);
  setRoomWithDealAnimation(nextRoom);
}

/**
 * Replaces the room and animates the newly dealt cards from the deck.
 * @param {Array<Card|null>} nextRoom - The 4 slots of the new room
 */
function setRoomWithDealAnimation(nextRoom) {
  cancelDealAnimations();

  const previousRoom = state.currentRoom;
  // Slots whose card changed are newly dealt (the leftover card stays put)
  const newSlots = nextRoom.reduce((slots, card, i) => {
    if (card !== previousRoom[i]) slots.push(i);
    return slots;
  }, []);

  const shouldAnimate = newSlots.length > 0 && !prefersReducedMotion();
  if (shouldAnimate) {
    newSlots.forEach((slot) => dealingSlots.add(slot));
  }

  state.currentRoom = nextRoom;

  if (shouldAnimate) {
    dealCardsIntoRoom(newSlots);
  }
}

/**
 * Flies a card back from the deck to each newly dealt room slot, then reveals
 * the real card face once the back lands.
 * @param {number[]} slots - Room slot indices to animate
 */
function dealCardsIntoRoom(slots) {
  const generation = dealGeneration;
  const deckRect = cardCounterEl.getBoundingClientRect();

  slots.forEach((slotIndex, order) => {
    const targetEl = roomEl.children[slotIndex];
    if (!targetEl) return;

    const targetRect = targetEl.getBoundingClientRect();
    const flyingCard = document.createElement("div");
    flyingCard.classList.add("card", "back", "dealing-card");
    flyingCard.style.left = `${deckRect.left}px`;
    flyingCard.style.top = `${deckRect.top}px`;
    flyingCard.style.width = `${deckRect.width}px`;
    flyingCard.style.height = `${deckRect.height}px`;
    document.body.appendChild(flyingCard);

    const dx = targetRect.left - deckRect.left;
    const dy = targetRect.top - deckRect.top;
    const rotation = order % 2 === 0 ? -8 : 8;

    const animation = flyingCard.animate(
      [
        { transform: "translate(0, 0) rotate(0deg)" },
        {
          transform: `translate(${dx}px, ${dy}px) rotate(${rotation}deg)`,
          offset: 0.85,
        },
        { transform: `translate(${dx}px, ${dy}px) rotate(0deg)` },
      ],
      {
        duration: DEAL_DURATION,
        delay: order * DEAL_STAGGER,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "both",
      }
    );

    const deal = { animation, flyingCard, slotIndex, generation };
    activeDeals.push(deal);

    const finish = (reveal) => {
      flyingCard.remove();
      activeDeals = activeDeals.filter((d) => d !== deal);
      if (generation !== dealGeneration) return;
      dealingSlots.delete(slotIndex);
      if (!reveal) return;

      const slotEl = roomEl.children[slotIndex];
      if (slotEl) {
        slotEl.classList.remove("deal-pending");
        slotEl.classList.add("deal-reveal");
      }
    };

    animation.onfinish = () => finish(true);
    animation.oncancel = () => finish(false);
  });
}

/**
 * Flies a clone of the equipped weapon card from its room slot into the weapon
 * slot, then reveals the real weapon card.
 * @param {DOMRect} sourceRect - Bounding box of the room card being equipped
 */
function animateWeaponEquip(sourceRect) {
  cancelEquipAnimation();
  if (prefersReducedMotion()) return;

  const targetEl = weaponEl.firstElementChild;
  if (!targetEl) return;

  const targetRect = targetEl.getBoundingClientRect();
  const flyingCard = targetEl.cloneNode(true);
  flyingCard.classList.add("equipping-card");
  Object.assign(flyingCard.style, {
    position: "fixed",
    left: `${sourceRect.left}px`,
    top: `${sourceRect.top}px`,
    width: `${sourceRect.width}px`,
    height: `${sourceRect.height}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: "1000",
  });
  document.body.appendChild(flyingCard);
  targetEl.classList.add("equip-pending");

  const dx = targetRect.left - sourceRect.left;
  const dy = targetRect.top - sourceRect.top;
  const animation = flyingCard.animate(
    [
      { transform: "translate(0, 0) rotate(0deg) scale(1)" },
      {
        transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 18}px) rotate(-6deg) scale(1.1)`,
        offset: 0.55,
      },
      { transform: `translate(${dx}px, ${dy}px) rotate(0deg) scale(1)` },
    ],
    {
      duration: EQUIP_DURATION,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "both",
    }
  );

  const equip = { animation, flyingCard, targetEl };
  activeEquipAnimation = equip;

  const finish = (reveal) => {
    if (activeEquipAnimation !== equip) return;
    activeEquipAnimation = null;
    flyingCard.remove();
    targetEl.classList.remove("equip-pending");
    if (reveal && targetEl.isConnected) {
      targetEl.classList.add("equip-reveal");
    }
  };

  animation.onfinish = () => finish(true);
  animation.oncancel = () => finish(false);
}

/**
 * Flies a clone of the used potion card from the room to the d20, fading out
 * and shrinking slightly as it arrives.
 * @param {HTMLElement} sourceEl - The room element of the potion card
 */
function animatePotionUse(sourceEl) {
  cancelPotionAnimation();
  if (prefersReducedMotion()) return;

  const sourceRect = sourceEl.getBoundingClientRect();
  const healthRect = healthEl.getBoundingClientRect();
  const flyingCard = sourceEl.cloneNode(true);
  flyingCard.classList.remove("deal-pending", "deal-reveal");
  flyingCard.classList.add("using-potion");
  Object.assign(flyingCard.style, {
    position: "fixed",
    left: `${sourceRect.left}px`,
    top: `${sourceRect.top}px`,
    width: `${sourceRect.width}px`,
    height: `${sourceRect.height}px`,
    margin: "0",
    pointerEvents: "none",
    zIndex: "1000",
  });
  document.body.appendChild(flyingCard);

  const dx =
    healthRect.left +
    healthRect.width / 2 -
    (sourceRect.left + sourceRect.width / 2);
  const dy =
    healthRect.top +
    healthRect.height / 2 -
    (sourceRect.top + sourceRect.height / 2);

  const animation = flyingCard.animate(
    [
      { opacity: 1, transform: "translate(0, 0) rotate(0deg) scale(1)" },
      {
        opacity: 0.85,
        transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 12}px) rotate(-5deg) scale(0.9)`,
        offset: 0.55,
      },
      {
        opacity: 0,
        transform: `translate(${dx}px, ${dy}px) rotate(0deg) scale(0.6)`,
      },
    ],
    {
      duration: POTION_DURATION,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "both",
    }
  );

  const potion = { animation, flyingCard };
  activePotionAnimation = potion;

  const finish = () => {
    if (activePotionAnimation !== potion) return;
    activePotionAnimation = null;
    flyingCard.remove();
  };

  animation.onfinish = finish;
  animation.oncancel = finish;
}

/* PLAYER ACTIONS */
/**
 * Select an object to show its description
 * @param {Card|Weapon|string} object - The object to show the description for
 */
function selectObject(object) {
  if (!object) return;
  if (state.isGameOver) return;

  state.selectedObject = object;
}

/**
 * Fights a monster card
 * @param {Card} card - The monster card to fight
 * @param {boolean} isBarehanded - Whether to fight barehanded or with a weapon
 */
function fightMonster(card, isBarehanded) {
  if (state.isGameOver) return;
  if (!card) return;

  const type = card.getType();

  if (type !== "monster") {
    log("You can't fight that!");
    return;
  }

  state.selectedObject = null;
  if (isBarehanded) {
    const didSurvive = takeDamage(card.value);
    if (!didSurvive) {
      log(`Fought the ${highlight(card.getTitle(), "name", card.suit)} barehanded but did not survive.`);
      return;
    }
    log(
      `Defeated the ${highlight(card.getTitle(), "name", card.suit)} barehanded and took ${highlight(card.value, "damage")} damage.`
    );
  } else {
    if (!state.weapon) {
      log("Please equip a weapon first.");
      return;
    }

    if (state.weapon.durability <= card.value) {
      log("Not enough durability!");
      return;
    }

    const excess = card.value - state.weapon.value;
    if (excess > 0) {
      const didSurvive = takeDamage(excess);
      if (!didSurvive) {
        log(`Fought the ${highlight(card.getTitle(), "name", card.suit)} but did not survive.`);
        return;
      }
      log(
        `Defeated the ${highlight(card.getTitle(), "name", card.suit)}, but took ${highlight(excess, "damage")} excess damage.`
      );
    } else {
      log(`Defeated the ${highlight(card.getTitle(), "name", card.suit)}.`);
    }
    state.weapon.durability = card.value;
    fadingDeadMonster = new DeadMonster(card.suit, card.value, false);
    state.weaponChain = [...state.weaponChain, fadingDeadMonster];
  }

  remainingMonsters--;

  dissolveMonsterCard(card);
  playCard(card);
}

/**
 * Equips a weapon card
 * @param {Weapon} card - The weapon card to equip
 */
function equipWeapon(card) {
  if (state.isGameOver) return;
  if (!card) return;

  if (card.getType() !== "weapon") {
    log("You can't equip that!");
    return;
  }

  state.selectedObject = null;
  // Capture the room card's position before playCard() empties its slot.
  const cardIndex = state.currentRoom.indexOf(card);
  const sourceEl = cardIndex !== -1 ? roomEl.children[cardIndex] : null;
  const sourceRect =
    sourceEl && !dealingSlots.has(cardIndex)
      ? sourceEl.getBoundingClientRect()
      : null;

  // Assigning state.weapon first lays out the weapon slot and divider, so the
  // flight lands on the card's final position.
  state.weapon = new Weapon(card.suit, card.value, true);
  state.weaponChain = [];

  if (sourceRect) {
    animateWeaponEquip(sourceRect);
  }

  log(`Equipped the ${highlight(card.getTitle(), "name", card.suit)}.`);
  playCard(card);
}

/**
 * Drinks a potion card
 * @param {Card} card - The potion card to drink
 */
function drinkPotion(card) {
  if (state.isGameOver) return;
  if (!card) return;

  if (card.getType() !== "potion") {
    log("You can't drink that!");
    return;
  }

  state.selectedObject = null;
  // Capture the room card element before playCard() empties its slot.
  const cardIndex = state.currentRoom.indexOf(card);
  const sourceEl =
    cardIndex !== -1 && !dealingSlots.has(cardIndex)
      ? roomEl.children[cardIndex]
      : null;

  if (!canDrinkPotion) {
    log(`Drank the ${highlight(card.getTitle(), "name", card.suit)}, but it had no effect.`);
  } else {
    const restoredHealth = Math.min(card.value, 20 - state.health);
    lastPotionHadNoEffect = restoredHealth === 0;
    state.health = Math.min(20, state.health + card.value);
    canDrinkPotion = false;

    startHealthParticles();
    healthEl.classList.add("potion-used");

    log(
      `Drank the ${highlight(card.getTitle(), "name", card.suit)}, restored ${highlight(restoredHealth, "health")} health.`
    );
  }

  if (sourceEl) {
    animatePotionUse(sourceEl);
  }
  playCard(card);
}

/**
 * Completes the action of playing a card after the action is done
 * @param {Card} card - The card to play
 */
function playCard(card) {
  if (state.isGameOver) return;
  if (!card) return;

  lastCardPlayed = card;

  const cardIndex = state.currentRoom.findIndex(
    (roomCard) =>
      roomCard && roomCard.suit === card.suit && roomCard.value === card.value
  );
  if (cardIndex !== -1) {
    const nextRoom = [...state.currentRoom];
    nextRoom[cardIndex] = null;
    state.currentRoom = nextRoom;
  }

  // disable Run action after playing a card
  state.canRun = false;

  checkIfRoomFinished();
}

/**
 * Runs away from the current room
 */
function runAway() {
  if (!state.canRun) {
    log("You can't run twice in a row or after you have selected a card!");
    return;
  }

  state.deck = [...state.deck, ...state.currentRoom.filter(Boolean)];
  state.canRun = false;
  state.selectedObject = null;

  drawRoom();
  log("You ran from the room.");
}

/**
 * Takes damage from the player and checks if the player is dead
 * @param {number} amount - The amount of damage to take
 * @return {boolean} - Returns true if the player survived, false if dead
 */
function takeDamage(amount) {
  state.health = Math.max(0, state.health - amount);
  if (state.health === 0) {
    endGame(false);
    return false;
  }
  return true;
}

/* UI FUNCTIONS */
/**
 * Updates the room UI with the current room cards.
 * Each room slot renders its card, or an empty card if that slot has been played.
 */
function updateRoomUI() {
  roomEl.innerHTML = "";

  for (let i = 0; i < ROOM_SIZE; i++) {
    const card = state.currentRoom[i];
    if (card) {
      const el = createCardElement(card);
      el.onclick = () => selectObject(card);
      if (dealingSlots.has(i)) {
        el.classList.add("deal-pending");
      }
      roomEl.appendChild(el);
    } else {
      roomEl.appendChild(createEmptyCardElement());
    }
  }
}

function updateWeaponChainUI() {
  weaponMonstersEl.innerHTML = "";

  if (state.weaponChain.length > 0) {
    weaponMonstersEl.style.display = "flex";

    state.weaponChain.forEach((monster, index) => {
      const mCard = createCardElement(monster);
      mCard.onclick = () => selectObject(monster);

      // compress the cards depending on the number of cards in the chain
      let overlapMargin = 0;
      if (index !== 0) {
        overlapMargin =
          OVERLAP_MARGIN_MAP[state.weaponChain.length] || MAX_OVERLAP_MARGIN;
      }
      mCard.style.marginLeft = `${overlapMargin}px`;

      if (monster === fadingDeadMonster) {
        mCard.classList.add("dead-monster-fade-in");
      }

      weaponMonstersEl.appendChild(mCard);
    });
  } else {
    weaponMonstersEl.style.display = "none";
  }
  dividerEl.style.display =
    state.weapon && state.weaponChain.length > 0 ? "block" : "none";
  fadingDeadMonster = null;
}

function updateWeaponUI() {
  cancelEquipAnimation();
  weaponEl.innerHTML = "";

  if (state.weapon) {
    const weaponCard = createCardElement(state.weapon);
    weaponEl.appendChild(weaponCard);

    dividerEl.style.display =
      state.weaponChain.length > 0 ? "block" : "none";
  } else {
    dividerEl.style.display = "none";
  }
}

/**
 * Creates a card element with a suit and value
 * @param {Card} card - The card object to create an element for
 * @returns card HTML element
 */
function createCardElement(card) {
  const el = document.createElement("div");
  el.classList.add("card");

  if (settings.textOnlyCards) {
    el.innerText = card.toCardFace();
    el.classList.add(card.suit);
  } else {
    el.style.background = `url('assets/deck/${card.suit}-${card.value}.png') no-repeat center center`;
    el.style.backgroundSize = "cover";
  }

  // add emphasis style if card is the selected card
  const isCardSelected =
    state.selectedObject &&
    state.selectedObject instanceof Card &&
    state.selectedObject.suit === card.suit &&
    state.selectedObject.value === card.value;

  if (isCardSelected) {
    switch (card.suit) {
      case "spade":
        el.classList.add("selected-monster");
        break;
      case "club":
        el.classList.add("selected-monster");
        break;
      case "heart":
        el.classList.add("selected-potion");
        break;
      case "diamond":
        el.classList.add("selected-weapon");
        break;
    }
  }
  return el;
}

/**
 * Creates an empty card element
 * @returns card HTML element
 */
function createEmptyCardElement() {
  const el = document.createElement("div");
  el.classList.add("card");
  el.classList.add("empty");
  return el;
}

function updateDeckContentsUI() {
  deckContentsEl.innerHTML = "";

  // Create table header for column labels (card values)
  const headerRow = document.createElement("tr");
  // Empty cell for row labels
  const emptyHeaderCell = document.createElement("th");
  headerRow.appendChild(emptyHeaderCell);
  // Create header cells for card values
  for (let j = 2; j <= 14; j++) {
    const headerCell = document.createElement("th");
    headerCell.textContent = faceValues[j] || j;
    headerRow.appendChild(headerCell);
  }
  deckContentsEl.appendChild(headerRow);

  // Populate deck contents with row labels (suits) and card data
  for (let i = 0; i < 4; i++) {
    const row = document.createElement("tr");
    const rowLabelCell = document.createElement("th");
    rowLabelCell.textContent = suitsNames[suits[i]];
    row.appendChild(rowLabelCell);

    for (let j = 2; j <= 14; j++) {
      const cell = document.createElement("td");
      const card = new Card(suits[i], j);
      const isInDeck =
        state.deck.some(
          (deckCard) =>
            deckCard.suit === card.suit && deckCard.value === card.value
        ) ||
        state.currentRoom.some(
          (roomCard) =>
            roomCard &&
            roomCard.suit === card.suit &&
            roomCard.value === card.value
        );

      cell.innerHTML = isInDeck ? "&#10003;" : "";
      row.appendChild(cell);
    }
    deckContentsEl.appendChild(row);
  }
}

/* STATE SUBSCRIPTIONS */
/**
 * Updates the health UI with the current health value
 */
state.subscribe("health", (newHealth) => {
  let currentHealth = parseInt(healthEl.textContent) || 0;
  const healthDifference = newHealth - currentHealth;
  const step = healthDifference > 0 ? 1 : -1;

  // animate the health change
  const animationDuration = 800;
  const delay = Math.min(100, animationDuration / Math.abs(healthDifference));
  const interval = setInterval(() => {
    if (currentHealth !== newHealth) {
      currentHealth += step;
      healthEl.textContent = currentHealth;
    } else {
      clearInterval(interval);
    }
  }, delay);

  const color = getHealthGlowColor(state.health);
  const glowStyle = `
    0 0 30px ${color},
    0 0 40px ${color},
    0 0 60px ${color},
    0 0 100px ${color}
  `;

  // Apply a stronger glow effect if health is below 10
  if (newHealth < 10) {
    healthEl.style.textShadow = `${glowStyle}, ${glowStyle}`;
  } else {
    healthEl.style.textShadow = glowStyle;
  }

  // Set the color overlay on the d20
  healthEl.style.setProperty("--health-color", color);
});

state.subscribe("deck", (newDeck) => {
  cardCounterEl.textContent = `${newDeck.length}`;

  if (newDeck.length === 0) {
    cardCounterEl.classList.remove("back");
    cardCounterEl.classList.add("empty");
  } else {
    cardCounterEl.classList.remove("empty");
    cardCounterEl.classList.add("back");
  }
});

state.subscribe("currentRoom", () => {
  updateRoomUI();

  if (settings.showDeckContents) {
    updateDeckContentsUI();
  }
});

/**
 * Updates the weapon UI with the current weapon
 */
state.subscribe("weapon", () => {
  updateWeaponUI();
});

/**
 * Updates the chain of monsters
 */
state.subscribe("weaponChain", () => {
  updateWeaponChainUI();
});

/**
 * Updates the object details text based on the selected object
 */
state.subscribe("selectedObject", (newSelectedObject) => {
  if (newSelectedObject) {
    updateRoomUI();
    updateWeaponUI();
    updateWeaponChainUI();

    cardDetails.style.display = "flex";

    if (newSelectedObject instanceof Card) {
      const type = newSelectedObject.getType();

      // reset actions visibility
      cardPrimaryActionEl.style.display = "block";
      cardSecondaryActionEl.style.display = "block";
      cardPrimaryActionEl.classList.remove("red", "green", "orange");
      cardSecondaryActionEl.classList.remove("red", "green", "orange");

      cardNameEl.classList.remove("heart", "diamond", "spade", "club");
      cardNameEl.classList.add(newSelectedObject.suit);
      cardNameEl.textContent = newSelectedObject.getTitle();
      cardTypeEl.textContent = capitalizeFirstLetter(
        newSelectedObject.getType()
      );
      cardDescriptionEl.innerHTML = newSelectedObject.getDescription();

      if (type === "monster") {
        cardPrimaryActionEl.textContent = "Fight barehanded";
        cardPrimaryActionEl.classList.add("orange");
        cardPrimaryActionEl.onclick = () =>
          fightMonster(newSelectedObject, true);
        cardSecondaryActionEl.textContent = "Fight with weapon";
        cardSecondaryActionEl.classList.add("green");
        cardSecondaryActionEl.disabled = false;
        cardSecondaryActionEl.onclick = () =>
          fightMonster(newSelectedObject, false);

        // disable secondary action if weapon cannot be used
        if (!state.weapon || state.weapon.durability <= newSelectedObject.value) {
          cardSecondaryActionEl.textContent = !state.weapon
            ? "No weapon equipped"
            : "Not enough durability";

          cardSecondaryActionEl.classList.remove("green");
          cardSecondaryActionEl.disabled = true;
          cardSecondaryActionEl.onclick = null;
        }
      } else if (type === "dead monster") {
        // hide actions if monster is already dead
        cardPrimaryActionEl.style.display = "none";
        cardSecondaryActionEl.style.display = "none";
      } else if (type === "weapon") {
        cardPrimaryActionEl.textContent = "Equip";
        cardPrimaryActionEl.classList.add("green");
        cardPrimaryActionEl.onclick = () => equipWeapon(newSelectedObject);

        // hide action if weapon is already equipped
        if (newSelectedObject.isEquipped) {
          cardPrimaryActionEl.style.display = "none";
        }
        // no secondary action
        cardSecondaryActionEl.style.display = "none";
      } else if (type === "potion") {
        cardPrimaryActionEl.textContent = canDrinkPotion
          ? "Drink"
          : "Drink (no effect)";
        cardPrimaryActionEl.classList.add(canDrinkPotion ? "green" : "red");
        cardPrimaryActionEl.onclick = () => drinkPotion(newSelectedObject);

        // no secondary action
        cardSecondaryActionEl.style.display = "none";
      }
    } else {
      cardNameEl.classList.remove("heart", "diamond", "spade", "club");
      // show description for health, deck or equipped weapon
      switch (newSelectedObject) {
        case "health":
          cardNameEl.textContent = "d20";
          cardTypeEl.textContent = "Health";
          cardDescriptionEl.textContent =
            "A 20-sided die. Shows your health points. Capped at 20.";
          break;
        case "deck":
          cardNameEl.textContent = "Deck of cards";
          cardTypeEl.textContent = "Dungeon";
          cardDescriptionEl.textContent =
            "The source of all cards. Cards are dealt in 'rooms', which are groups of 4 cards. Defeat all 26 monster cards to win.";
          break;
        case "empty-weapon":
          cardNameEl.textContent = "Empty weapon slot";
          cardTypeEl.textContent = "Slot";
          cardDescriptionEl.textContent =
            "Equip a Diamond card as a weapon to fight monsters more effectively.";
          break;
      }
      // hide actions
      cardPrimaryActionEl.style.display = "none";
      cardSecondaryActionEl.style.display = "none";
    }
  } else {
    cardDetails.style.display = "none";
  }
});

/**
 * Updates the run button state based on the canRun property
 */
state.subscribe("canRun", (newCanRun) => {
  runBtn.disabled = !newCanRun;
});

/**
 * Renders the log, showing only the latest entry unless full history is expanded
 */
function renderLog() {
  const lines = state.logs
    .split("\n")
    .filter((line) => line.trim() !== "");
  const hasHistory = lines.length > 1;

  if (!hasHistory) {
    isLogHistoryExpanded = false;
  }

  const visibleLines = isLogHistoryExpanded ? lines : lines.slice(0, 1);
  logEl.innerHTML = visibleLines.join("\n");
  logHistoryToggleEl.hidden = !hasHistory;
  logHistoryToggleEl.textContent = isLogHistoryExpanded
    ? "Hide full history"
    : "Show full history";
}

/**
 * Updates the log UI with the current logs
 */
state.subscribe("logs", () => {
  renderLog();
});

logHistoryToggleEl.addEventListener("click", () => {
  isLogHistoryExpanded = !isLogHistoryExpanded;
  renderLog();
});

/**
 * Updates the restart button state based on the isGameOver property
 */
state.subscribe("isGameOver", (isGameOver) => {
  if (isGameOver) {
    restartButtonEl.style.display = "block";
  } else {
    restartButtonEl.style.display = "none";
  }
});

/**
 * Updates the prompt text based on the didWin property
 */
state.subscribe("didWin", (didWin) => {
  if (didWin) {
    promptEl.textContent = "You win!";
    scoreEl.textContent = `Score: ${calculateScore()}`;
    scoreEl.style.display = "block";
  } else {
    if (state.isGameOver) {
      promptEl.textContent = "You died.";
      scoreEl.textContent = `Score: ${calculateScore()}`;
      scoreEl.style.display = "block";
    } else {
      promptEl.textContent =
        "Interact with 3 cards in the room or Run to proceed. Click objects to inspect.";
      scoreEl.style.display = "none";
    }
  }
});

settings.subscribe("textOnlyCards", () => {
  updateRoomUI();
  updateWeaponUI();
  updateWeaponChainUI();
});

settings.subscribe("showDeckContents", () => {
  if (settings.showDeckContents) {
    updateDeckContentsUI();
  } else {
    deckContentsEl.innerHTML = "";
  }
});

/* GAME CHECKER FUNCTIONS */
/**
 * Calculates the final score when the game ends
 * @returns {number} The final score
 */
function calculateScore() {
  if (!state.didWin) {
    // Player died: subtract all remaining monster values from health (which is 0)
    const remainingMonsterSum = [...state.deck, ...state.currentRoom]
      .filter((card) => card && card.getType() === "monster")
      .reduce((sum, card) => sum + card.value, 0);
    return state.health - remainingMonsterSum;
  } else {
    // Player won: score is health
    // Special case: if health was already 20 and last card was a potion with no effect, add potion value
    if (
      lastPotionHadNoEffect &&
      lastCardPlayed &&
      lastCardPlayed.getType() === "potion"
    ) {
      return state.health + lastCardPlayed.value;
    }
    return state.health;
  }
}

/**
 * Checks if the room is finished and refills it if so, keeping any remaining
 * card in its original slot
 */
function checkIfRoomFinished() {
  const remainingCards = state.currentRoom.filter(Boolean);

  // Check if all cards have been used (player wins)
  if (remainingCards.length === 0 && state.deck.length === 0) {
    log("You cleared the entire dungeon! You win!");
    endGame(true);
    return;
  }

  if (remainingCards.length === 1) {
    const lastCard = remainingCards[0];
    const lastCardIndex = state.currentRoom.indexOf(lastCard);

    // fill the emptied slots from the deck while keeping the last card in place
    const nextRoom = Array.from(
      { length: ROOM_SIZE - 1 },
      (_, i) => state.deck[i] || null
    );
    state.deck = state.deck.slice(ROOM_SIZE - 1);
    nextRoom.splice(lastCardIndex, 0, lastCard);
    setRoomWithDealAnimation(nextRoom);

    state.canRun = true;
    canDrinkPotion = true;
    healthEl.classList.remove("potion-used");
    stopHealthParticles();
  }
}

/**
 * Ends the game and sets the game over state
 * @param {boolean} didWin - Whether the player won or lost the game
 */
function endGame(didWin) {
  state.canRun = false;
  state.isGameOver = true;
  state.selectedObject = null;
  state.didWin = didWin;
  stopHealthParticles();
}

/**
 * Logs a message to the game log
 * @param {string} message - The message to log
 */
function log(message) {
  state.logs = `${message}\n${state.logs}`;
}

/* DEBUGGER FUNCTIONS */
function overrideCurrentRoom() {
  currentRoom = [
    new Card("spade", 14),
    new Card("club", 13),
    new Card("spade", 12),
    new Card("diamond", 10),
  ];
}

function overrideWeaponChain() {
  state.weapon = new Weapon("diamond", 10, true);

  state.weaponChain = [
    new Card("club", 2),
    new Card("club", 3),
    new Card("club", 4),
    new Card("club", 5),
    new Card("club", 6),
    new Card("club", 7),
    new Card("club", 8),
  ];
}

function increaseWeaponChain() {
  if (!state.weapon) {
    state.weapon = new Weapon("diamond", 10, true);
    equipWeapon(state.weapon);
  }

  weaponChain.push(new Card("spade", 10));
}

function simulateWinningLastRoom() {
  state.deck = [];
  state.currentRoom = [
    new Card("diamond", 2),
    new Card("heart", 10),
    new Card("heart", 3),
    new Card("spade", 3)
  ];
  state.canRun = false;
  remainingMonsters = 1;
  log("Debug: Simulated a winning last room.");
}

/* EVENT LISTENERS */
runBtn.onclick = () => {
  runAway();
};

restartButtonEl.onclick = () => {
  initializeGame();
};

healthEl.onclick = () => {
  selectObject("health");
};

cardCounterEl.onclick = () => {
  selectObject("deck");
};

weaponEl.onclick = () => {
  selectObject(state.weapon || "empty-weapon");
};

closeModalBtn.onclick = () => {
  modalEl.style.display = "none";
};

settingsBtn.onclick = () => {
  modalEl.style.display = "flex";
};

easyModeEl.addEventListener("change", (e) => {
  easyMode = e.target.checked;
});

textOnlyEl.addEventListener("change", (e) => {
  settings.textOnlyCards = e.target.checked;
});

deckContentsToggleEl.addEventListener("change", (e) => {
  settings.showDeckContents = e.target.checked;
});

restartButtonSettingsEl.onclick = () => {
  modalEl.style.display = "none";
  initializeGame();
};

// Wait until all card artwork is loaded and decoded before showing the first
// room, so cards render together instantly from the very first frame.
preloadAssets().then(initializeGame);
