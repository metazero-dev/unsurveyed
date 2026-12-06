// Classic RPG Multi-Page Dialogue Box (Space/Enter to advance, interactive topic & quest choices)
// + Vaelen's Bazaar Shop + Blacksmith Orin's Forge Tempering + Innkeeper Bram's Hearth Rest.
import type { FloorId } from "../dungeon/floors";
import type { Stats } from "../rpg/stats";
import type { NpcRole } from "../entities/npc";
import type { FloorProgression, QuestId } from "../rpg/quests";
import { gearUpgradeDelta, itemSellValue, itemUpgradeCost, resolveItemIcon, type LootItem } from "../rpg/loot";

export type ShopAction =
  | { kind: "potion_hp"; cost: number }
  | { kind: "potion_mp"; cost: number }
  | { kind: "rest"; cost: number }
  | { kind: "tome"; stat: keyof Stats; cost: number }
  | { kind: "gear"; slot: "weapon" | "armor"; cost: number }
  | { kind: "upgrade_item"; itemId: string; cost: number };

export interface NpcModalCallbacks {
  getGold: () => number;
  getFloor: () => FloorId;
  getProgression: () => FloorProgression | null;
  getTomesBought: () => number;
  getSellableItems: () => LootItem[];
  getUpgradeableItems: () => Array<{ item: LootItem; equipped: boolean }>;
  onBuy: (action: ShopAction) => { ok: boolean; message: string };
  onSell: (itemId: string) => { ok: boolean; message: string };
  onSellAllCommon: () => { ok: boolean; message: string };
  onAcceptQuest: (id: QuestId) => { ok: boolean; message: string };
  onClaimQuest: (id: QuestId) => { ok: boolean; message: string };
}

export interface NpcModal {
  openShop(): void;
  openForge(): void;
  openDialogue(role: NpcRole, floorId: FloorId): void;
  advanceDialogue(): void;
  close(): void;
  isOpen(): boolean;
  dispose(): void;
}

interface DialogueChoice {
  label: string;
  action: "shop" | "forge" | "rest" | "quest_accept" | "quest_claim" | "close" | "pages";
  questId?: QuestId;
  pages?: string[];
  accent?: string;
}

interface DialogueScript {
  speaker: string;
  subtitle: string;
  accent: string;
  intro: string[];
  choices: DialogueChoice[];
}

function buildQuestChoice(prog: FloorProgression | null, questId: QuestId): DialogueChoice | null {
  if (!prog) return null;
  const q = prog.quests[questId];
  if (!q) return null;
  if (q.status === "available") {
    const bonus = q.rewardGear ? " + Rare Gear" : q.rewardPotions ? ` + ${q.rewardPotions} Potions` : "";
    return {
      label: `Accept Quest: ${q.title} (+${q.rewardGold}g, +${q.rewardXp} XP${bonus})`,
      action: "quest_accept",
      questId,
      accent: "#ffd26a",
    };
  }
  if (q.status === "completed") {
    return {
      label: `Claim Reward: ${q.title} (+${q.rewardGold}g, +${q.rewardXp} XP)`,
      action: "quest_claim",
      questId,
      accent: "#7ef09c",
    };
  }
  if (q.status === "active") {
    return {
      label: `Quest In Progress: ${q.title} (${q.progress}/${q.goal})`,
      action: "pages",
      pages: [q.description],
      accent: "#9ec9ff",
    };
  }
  return null;
}

function buildDialogue(role: NpcRole, floorId: FloorId, prog: FloorProgression | null): DialogueScript {
  if (role === "merchant") {
    return {
      speaker: "Vaelen",
      subtitle: floorId === 1 ? "Lanternhearth Bazaar Peddler" : floorId === 4 ? "Deepwatch Quartermaster" : "Traveling Crypt Peddler",
      accent: "#ffd26a",
      intro: [
        floorId === 1
          ? "\"Welcome to the Lanternhearth Bazaar, delver. While the Miasma chokes the surface, gold has only one use down here, gearing up so you come back alive.\""
          : floorId === 4
            ? "\"You actually made it past Ignis! Deepwatch is the last friendly firelight before the Fifth Depth. Stock up on Tomes and Floor-4 gear before you descend!\""
            : "\"Fancy seeing a living face this deep! My pack is heavy with potions, forged steel, and ancient stat tomes.\"",
      ],
      choices: [
        { label: "Browse Goods (Open Shop)", action: "shop", accent: "#ffd26a" },
        {
          label: "Ask about life beneath the Miasma",
          action: "pages",
          pages: [
            "\"Three generations of my family have lived under these vaulted stones. Archmage Aurelius raised this monument when the Miasma first rolled across the sky.\"",
            "\"Every lantern here burns on ember-dust scavenged from the Ashen Vaults below. Visit Blacksmith Orin right beside me if you want your blade tempered.\"",
          ],
        },
        { label: "Farewell", action: "close" },
      ],
    };
  }

  if (role === "blacksmith") {
    return {
      speaker: "Blacksmith Orin",
      subtitle: "Master Forgesmith · Tempering Anvil",
      accent: "#ff7b38",
      intro: [
        "\"Hah! Don't step into the deeper crypts with un-tempered steel, delver. The monsters below Floor 1 will chew right through soft iron.\"",
        "\"Bring me gold from Captain Thorne's bounties and I'll temper your weapon and armor right here at the anvil, permanent power that carries all the way to the Fifth Depth!\"",
      ],
      choices: [
        { label: "Open Temper Forge (Upgrade Gear)", action: "forge", accent: "#ff9b54" },
        {
          label: "How does tempering work?",
          action: "pages",
          pages: [
            "\"Each Weapon Temper permanently adds +3 STR, +3 INT, and +2 DEX to your hero's combat mastery.\"",
            "\"Each Armor Temper permanently reinforces your vitality with +3 VIT and +18 Max HP. Stack a few levels before facing Ignis or Malakor!\"",
          ],
        },
        { label: "Back to the hearth.", action: "close" },
      ],
    };
  }

  if (role === "innkeeper") {
    const qChoice = buildQuestChoice(prog, "bram_supplies");
    const choices: DialogueChoice[] = [
      { label: "Rest by the Hearth (Full HP & MP - 15g, free if broke)", action: "rest", accent: "#7ef09c" },
    ];
    if (qChoice) choices.push(qChoice);
    choices.push(
      {
        label: "Hear tavern rumors",
        action: "pages",
        pages: [
          "\"Scouts say the deeper rooms hold golden treasure chests, press M anytime to view the full map of every chamber you've charted!\"",
          "\"If the Watch Gatehouse monsters hit too hard, clear a few outer rooms, claim Captain Thorne's bounty, and temper your blade at Orin's Forge.\"",
        ],
      },
      { label: "Thanks for the warmth, Bram.", action: "close" }
    );
    return {
      speaker: "Innkeeper Bram",
      subtitle: "Host of the Amber Flagon Tavern",
      accent: "#ffb86b",
      intro: [
        "\"Pull up a stool by the Amber Flagon, delver! A warm mug and a dry bunk are rare luxuries down here in the depths.\"",
        "\"Rest here anytime between delves to recover your full Health and Mana, and if you smash any crypt supply crates out there, bring word back to me!\"",
      ],
      choices,
    };
  }

  if (role === "guard") {
    const qChoice = buildQuestChoice(prog, "bounty_elite");
    const choices: DialogueChoice[] = [];
    if (qChoice) choices.push(qChoice);
    choices.push(
      {
        label: "How do I unlock the Descent Stairs?",
        action: "pages",
        pages: [
          prog && !prog.bossFloor
            ? `"The Watch won't let raw recruits plunge to their deaths. On Floor ${floorId}, you must cull at least ${prog.killsRequired} crypt monsters (${prog.killsDone}/${prog.killsRequired} done) AND slay the Floor Guardian to break the Descent Seal."`
            : "\"This floor is guarded by a colossal Boss. Defeat it to shatter the Descent Seal!\"",
          "\"Take my Bounty contract too, the named Elite carries a huge purse of gold and Rare gear that'll help you survive the next depth.\"",
        ],
      },
      {
        label: "Combat & navigation tips",
        action: "pages",
        pages: [
          "\"Use 1–4 for your class skills, Shift to dodge-roll, Q for potions, Space to jump over red boss slams, and M to view the full explored floor map!\"",
        ],
      },
      { label: "Stay vigilant, Captain.", action: "close" }
    );
    return {
      speaker: "Captain Thorne",
      subtitle: floorId === 4 ? "Deepwatch Commander · Bounty Board" : "Watchman of Lanternhearth · Bounty Board",
      accent: "#8cff9c",
      intro: [
        floorId === 4
          ? "\"Hold your ground, delver! Beyond this gatehouse lies the Abyssal Ossuary, and beneath it, the uncharted Fifth Depth.\""
          : "\"Step lively, delver. Beyond this Watch Gatehouse lies the Sunken Crypt. Don't rush straight for the stairs, gearing up is the only way you'll survive deeper.\"",
        "\"Check my Bounty Board before heading out. Hunt the named Elite on this floor and I'll pay you handsomely in Gold, XP, and Rare equipment.\"",
      ],
      choices,
    };
  }

  if (role === "mushroom_elder") {
    const qChoice = buildQuestChoice(prog, "elder_spores");
    const choices: DialogueChoice[] = [];
    if (qChoice) choices.push(qChoice);
    choices.push(
      {
        label: "Drink Spore-Cap Draught (Restore Full HP & MP — 15g)",
        action: "rest",
        accent: "#b58cff",
      },
      {
        label: "Ask about the Bone Catacombs & the Mushroom King",
        action: "pages",
        pages: [
          "\"Long before your Lanternhearth was carved from stone, my mycelial roots wove quietly through these damp halls.\"",
          "\"Then the Miasma seeped upward from the Fifth Depth. It twisted my kin into mindless Mushnubs and drove the Mushroom King mad with rot.\"",
          "\"Thin the blighted creatures roaming these chambers, traveler, and I shall gift you an heirloom grown in cleaner ages.\"",
        ],
      },
      { label: "Walk softly, Elder.", action: "close" }
    );
    return {
      speaker: "Elder Mycelius",
      subtitle: "Hermit of the Spore-Web · Bone Catacombs",
      accent: "#b58cff",
      intro: [
        "\"Hush, lantern-bearer... do not raise your steel. Not every cap in these catacombs has succumbed to the Miasma.\"",
        "\"The spore-web trembles with corruption. Aid an old hermit in thinning the blighted horde, and the deep earth will reward you.\"",
      ],
      choices,
    };
  }

  if (role === "ninja_hermit") {
    const qChoice = buildQuestChoice(prog, "kage_scrolls");
    const choices: DialogueChoice[] = [];
    if (qChoice) choices.push(qChoice);
    choices.push(
      {
        label: "Learn Secret Ninja Breathing (Restore Full HP & MP — 20g)",
        action: "rest",
        accent: "#4ee6ff",
      },
      {
        label: "Ask what a ninja is doing inside an ancient crypt",
        action: "pages",
        pages: [
          "\"I was sneaking past a goblin patrol, took one wrong turn at a torch sconce, and somehow ended up in the Ashen Vaults.\"",
          "\"To make matters worse, I tripped over a barrel and dropped my prized Shadow Scrolls! Smash a few crates around here and grab them for me.\"",
        ],
      },
      { label: "Stay hidden, Master Kage.", action: "close" }
    );
    return {
      speaker: "Master Kage",
      subtitle: "Lost Shadow of the Vaults · Floor 3",
      accent: "#4ee6ff",
      intro: [
        "\"Shhh! Keep your voice down... I am totally invisible in this dim lantern light.\"",
        "\"Alright, fine, you spotted me. Since you're already smashing crates around the Ashen Vaults, help a shinobi find his scrolls!\"",
      ],
      choices,
    };
  }

  if (role === "cactus_bandit") {
    const qChoice = buildQuestChoice(prog, "cactus_relics");
    const choices: DialogueChoice[] = [];
    if (qChoice) choices.push(qChoice);
    choices.push(
      {
        label: "Sip Prickly Pear Tonic (Restore Full HP & MP — 25g)",
        action: "rest",
        accent: "#7ef06a",
      },
      {
        label: "Ask how a sombrero cactus ended up underground",
        action: "pages",
        pages: [
          "\"A bandit's treasure map promised an endless oasis under the mountain! Turns out it meant the Abyssal Ossuary.\"",
          "\"Worst of all, those bone-heads down here ran off with my chili stash! Rough up five of them and I'll cut you in on the loot.\"",
        ],
      },
      { label: "Watch the spines, amigo!", action: "close" }
    );
    return {
      speaker: "Don Pinchos",
      subtitle: "Spiky Treasure Hunter · Abyssal Ossuary",
      accent: "#7ef06a",
      intro: [
        "\"Hola, amigo! Watch where you swing that steel — nobody hugs Don Pinchos twice!\"",
        "\"Those undead ruffians stole my prize chili spices. Help me settle the score and I'll reward you with gold and proper gear.\"",
      ],
      choices,
    };
  }

  if (role === "chicken_knight") {
    const qChoice = buildQuestChoice(prog, "cluck_egg");
    const choices: DialogueChoice[] = [];
    if (qChoice) choices.push(qChoice);
    choices.push(
      {
        label: "Eat Pep-Grain Ration (Restore Full HP & MP — 30g)",
        action: "rest",
        accent: "#ffe066",
      },
      {
        label: "Ask why a chicken is at the gates of the Hollow Throne",
        action: "pages",
        pages: [
          "\"Bok! Do not judge a knight by his feathers, traveler. I swore the Sacred Cluck Oath to vanquish Malakor!\"",
          "\"I only paused because my Lucky Golden Egg rolled into a nearby barrel. Find it for me, and my blessing — plus a fine heirloom — is yours!\"",
        ],
      },
      { label: "Fight with honor, Sir Clucksworth!", action: "close" }
    );
    return {
      speaker: "Sir Clucksworth",
      subtitle: "Champion of the Coop · Fifth Depth",
      accent: "#ffe066",
      intro: [
        "\"Bawk! Stand tall, warrior! Beyond these halls waits Malakor, the Hollow Sovereign!\"",
        "\"I would charge in myself, only... my Lucky Golden Egg fell into one of the barrels around here! Recover it and I'll reward you richly!\"",
      ],
      choices,
    };
  }

  // Archivist Lyra (Lore & Exploration Quest NPC)
  const floorIntro: Record<FloorId, string[]> = {
    1: [
      "\"Welcome to Lanternhearth, delver. I am Lyra, keeper of the Miasma Chronicle.\"",
      "\"Above these stones, the surface is uninhabitable, drowned in toxic Miasma. Centuries ago, Archmage Aurelius sealed humanity inside these subterranean vaults.\"",
      "\"Explore our town wings, the Amber Flagon Tavern to the west, Vaelen's Bazaar & Orin's Forge to the north, and Captain Thorne's Watch Gatehouse to the east!\"",
    ],
    2: [
      "\"You crossed into the Bone Catacombs! The air down here shimmers with emerald spore-fire.\"",
      "\"Aurelius's ancient wardens were laid to rest in these halls, now risen alongside the fungal Mushroom Kings. Chart the chambers and claim the Floor Guardian's key!\"",
    ],
    3: [
      "\"The Ashen Vaults, where Aurelius stored the ember-relics that keep Lanternhearth warm.\"",
      "\"Ignis, the Arcane Wyrm, claimed the descent chamber decades ago. Slay the Wyrm to open the path to Deepwatch Outpost on Floor 4!\"",
    ],
    4: [
      "\"Welcome to Deepwatch Outpost, the deepest refuge humanity has ever carved into the uncharted depths!\"",
      "\"Just one floor below us lies the mythical Fifth Depth: The Hollow Throne. Gear up, temper your weapons, and clear the Abyssal Ossuary first!\"",
    ],
    5: [
      "\"We have reached the uncharted bottom of the First Descent. No living soul has stood here since the Age of Miasma.\"",
      "\"Malakor, the Hollow Sovereign, feeds on the Miasma seeping through the deepest cracks. End him, and our subterranean refuge will endure!\"",
    ],
  };

  const lyraQuest = buildQuestChoice(prog, "lyra_explore");
  const lyraChoices: DialogueChoice[] = [];
  if (lyraQuest) lyraChoices.push(lyraQuest);
  lyraChoices.push(
    {
      label: "Who was Archmage Aurelius?",
      action: "pages",
      pages: [
        "\"Half history, half legend. When the Miasma blotted out the sun, Aurelius carved the five strata beneath Lanternhearth and sealed the upper vault against the poison.\"",
        "\"Some say he vanished into the Fifth Depth to bind whatever slept beneath the mountain. None ever saw him return.\"",
      ],
    },
    { label: "I'll carry your lantern deeper.", action: "close" }
  );

  return {
    speaker: "Archivist Lyra",
    subtitle: `Keeper of the Miasma Chronicle · Floor ${floorId}`,
    accent: "#7ce8ff",
    intro: floorIntro[floorId] ?? floorIntro[1],
    choices: lyraChoices,
  };
}

export function createNpcModal(parent: HTMLElement, cb: NpcModalCallbacks): NpcModal {
  const backdrop = document.createElement("div");
  backdrop.id = "npc-modal";
  backdrop.style.cssText =
    "position:fixed;inset:0;z-index:85;display:none;align-items:flex-end;justify-content:center;padding-bottom:28px;background:rgba(8,6,12,0.52);font-family:system-ui,-apple-system,sans-serif;color:#f4efe6;";

  const box = document.createElement("div");
  box.style.cssText =
    "width:min(620px,94vw);max-height:82dvh;overflow-y:auto;box-sizing:border-box;background:rgba(18,13,26,0.96);border:1px solid #8a6c3e;border-radius:12px;padding:16px 18px;box-shadow:0 16px 48px rgba(0,0,0,0.8);";
  backdrop.appendChild(box);
  parent.appendChild(backdrop);

  let mode: "closed" | "dialogue" | "shop" | "forge" = "closed";
  let currentRole: NpcRole = "lore";
  let statusMsg = "";
  let currentScript: DialogueScript | null = null;
  let activePages: string[] = [];
  let pageIdx = 0;
  let openedAt = 0;

  function renderDialogue(): void {
    if (!currentScript) return;
    backdrop.style.alignItems = "flex-end";
    backdrop.style.paddingBottom = "28px";

    const hasMore = pageIdx < activePages.length - 1;
    const text = activePages[pageIdx] ?? "";
    const pageIndicator = activePages.length > 1 ? `(${pageIdx + 1}/${activePages.length})` : "";

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(138,108,62,0.45);padding-bottom:8px;margin-bottom:12px;">
        <div>
          <span style="font-size:16px;font-weight:800;letter-spacing:0.12em;color:${currentScript.accent};text-transform:uppercase;">${currentScript.speaker}</span>
          <span style="font-size:11px;color:#b8ad9d;margin-left:10px;">${currentScript.subtitle} ${pageIndicator}</span>
        </div>
        <button data-close style="background:transparent;border:1px solid #6b5634;color:#f0d9a8;border-radius:6px;padding:3px 9px;cursor:pointer;font-size:11px;">ESC</button>
      </div>
      ${statusMsg ? `<div style="margin-bottom:10px;padding:7px 11px;border-radius:7px;background:rgba(126,240,156,0.14);border:1px solid rgba(126,240,156,0.45);color:#bdf7cc;font-size:12px;font-weight:600;">${statusMsg}</div>` : ""}
      <div style="font-size:15px;line-height:1.65;color:#f4efe6;min-height:60px;margin-bottom:14px;">${text}</div>
      <div data-footer></div>
    `;

    const footer = box.querySelector("[data-footer]") as HTMLDivElement;
    if (hasMore) {
      footer.innerHTML = `
        <div style="display:flex;justify-content:flex-end;align-items:center;gap:12px;">
          <span style="font-size:11px;color:#a89b87;letter-spacing:0.08em;">PRESS <b style="color:#f4dfaa;">SPACE</b> TO CONTINUE</span>
          <button data-next style="background:linear-gradient(180deg,#59401d,#3a2811);border:1px solid #d4ab62;color:#fff0cc;border-radius:7px;padding:6px 16px;font-size:12px;font-weight:700;cursor:pointer;">Continue ▸</button>
        </div>
      `;
      footer.querySelector("[data-next]")?.addEventListener("click", () => advanceDialogue());
    } else {
      footer.style.cssText = "display:flex;flex-direction:column;gap:7px;";
      for (const ch of currentScript.choices) {
        const btn = document.createElement("button");
        const borderCol = ch.accent ? ch.accent : "rgba(180,140,80,0.45)";
        const textCol = ch.accent ? ch.accent : "#f5e6c8";
        btn.style.cssText =
          `text-align:left;background:rgba(46,35,62,0.88);border:1px solid ${borderCol};color:${textCol};border-radius:7px;padding:8px 13px;font-size:13px;font-weight:600;cursor:pointer;`;
        btn.textContent = `▸ ${ch.label}`;
        btn.addEventListener("mouseenter", () => (btn.style.background = "rgba(82,60,34,0.95)"));
        btn.addEventListener("mouseleave", () => (btn.style.background = "rgba(46,35,62,0.88)"));
        btn.addEventListener("click", () => {
          if (ch.action === "shop") {
            openShop();
          } else if (ch.action === "forge") {
            openForge();
          } else if (ch.action === "rest") {
            const cost = cb.getGold() < 15 ? 0 : 15;
            const res = cb.onBuy({ kind: "rest", cost });
            statusMsg = res.message;
            renderDialogue();
          } else if (ch.action === "quest_accept" && ch.questId) {
            const res = cb.onAcceptQuest(ch.questId);
            statusMsg = res.message;
            currentScript = buildDialogue(currentRole, cb.getFloor(), cb.getProgression());
            renderDialogue();
          } else if (ch.action === "quest_claim" && ch.questId) {
            const res = cb.onClaimQuest(ch.questId);
            statusMsg = res.message;
            currentScript = buildDialogue(currentRole, cb.getFloor(), cb.getProgression());
            renderDialogue();
          } else if (ch.action === "close") {
            close();
          } else if (ch.action === "pages" && ch.pages) {
            statusMsg = "";
            activePages = ch.pages;
            pageIdx = 0;
            renderDialogue();
          }
        });
        footer.appendChild(btn);
      }
    }

    box.querySelector("[data-close]")?.addEventListener("click", () => close());
  }

  function renderShop(): void {
    backdrop.style.alignItems = "center";
    backdrop.style.paddingBottom = "0";
    const gold = cb.getGold();
    const floor = cb.getFloor();
    const gearCost = 65 + floor * 38;
    const tomeCost = 150 + floor * 55 + cb.getTomesBought() * 45;
    const sellItems = cb.getSellableItems();
    const hasCommon = sellItems.some((i) => i.rarity === "common");

    const rows: Array<{ title: string; desc: string; cost: number; action: ShopAction }> = [
      { title: "Crimson Health Potion", desc: "Restores ~45% Max HP (press Q).", cost: 28, action: { kind: "potion_hp", cost: 28 } },
      { title: "Azure Mana Elixir", desc: "Adds 1 Mana Potion (+MP restore).", cost: 25, action: { kind: "potion_mp", cost: 25 } },
      { title: "Tome of Might (+1 STR)", desc: "Permanently increases Strength (+1).", cost: tomeCost, action: { kind: "tome", stat: "str", cost: tomeCost } },
      { title: "Tome of Arcana (+1 INT)", desc: "Permanently increases Intellect & Max MP.", cost: tomeCost, action: { kind: "tome", stat: "int", cost: tomeCost } },
      { title: "Tome of Agility (+1 DEX)", desc: "Permanently increases Crit Chance & Speed.", cost: tomeCost, action: { kind: "tome", stat: "dex", cost: tomeCost } },
      { title: "Tome of Vigor (+1 VIT)", desc: "Permanently increases Vitality & Max HP.", cost: tomeCost, action: { kind: "tome", stat: "vit", cost: tomeCost } },
      { title: `Floor ${floor} Forged Weapon`, desc: "Guaranteed Uncommon–Epic weapon scaled to this floor.", cost: gearCost, action: { kind: "gear", slot: "weapon", cost: gearCost } },
      { title: `Floor ${floor} Forged Armor`, desc: "Guaranteed Uncommon–Epic armor scaled to this floor.", cost: gearCost, action: { kind: "gear", slot: "armor", cost: gearCost } },
    ];

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(138,108,62,0.5);padding-bottom:10px;margin-bottom:12px;">
        <div>
          <div style="font-size:17px;font-weight:800;letter-spacing:0.12em;color:#f3d286;">VAELEN'S CRYPT BAZAAR</div>
          <div style="font-size:12px;color:#b8ad9d;margin-top:2px;">Buy supplies or sell unwanted bag gear on Floor ${floor}.</div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;">
          <div style="font-size:15px;font-weight:800;color:#ffd86b;">🪙 ${gold}g</div>
          <button data-close style="background:transparent;border:1px solid #6b5634;color:#f0d9a8;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px;">Close [Esc]</button>
        </div>
      </div>
      ${statusMsg ? `<div style="margin-bottom:10px;padding:7px 11px;border-radius:7px;background:rgba(255,210,110,0.12);border:1px solid rgba(255,210,110,0.35);color:#ffe4a8;font-size:12px;">${statusMsg}</div>` : ""}
      <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#d6b26e;margin-bottom:6px;">Buy Goods</div>
      <div data-items style="display:flex;flex-direction:column;gap:6px;margin-bottom:14px;"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <span style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#d6b26e;">Sell Bag Gear (${sellItems.length})</span>
        ${hasCommon ? `<button data-sell-common style="background:rgba(120,86,36,0.65);border:1px solid #c99c4c;color:#ffe6b0;border-radius:5px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;">Sell All Common</button>` : ""}
      </div>
      <div data-sell style="display:flex;flex-direction:column;gap:5px;"></div>
    `;

    const list = box.querySelector("[data-items]") as HTMLDivElement;
    for (const r of rows) {
      const canAfford = gold >= r.cost;
      const row = document.createElement("div");
      row.style.cssText =
        "display:flex;justify-content:space-between;align-items:center;padding:7px 11px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);";
      row.innerHTML = `
        <div>
          <div style="font-size:13px;font-weight:700;color:#f6efe2;">${r.title}</div>
          <div style="font-size:11px;color:#b0a69a;">${r.desc}</div>
        </div>
        <button ${canAfford ? "" : "disabled"} style="min-width:78px;padding:6px 11px;border-radius:7px;border:1px solid ${canAfford ? "#d4a84e" : "#444"};background:${canAfford ? "linear-gradient(180deg,#59401d,#3a2811)" : "#232028"};color:${canAfford ? "#ffe5a3" : "#777"};font-weight:700;font-size:12px;cursor:${canAfford ? "pointer" : "not-allowed"};">${r.cost}g</button>
      `;
      row.querySelector("button")?.addEventListener("click", () => {
        const res = cb.onBuy(r.action);
        statusMsg = res.message;
        renderShop();
      });
      list.appendChild(row);
    }

    const sellList = box.querySelector("[data-sell]") as HTMLDivElement;
    if (sellItems.length === 0) {
      sellList.innerHTML = `<div style="font-size:12px;color:#8b8172;padding:6px 4px;">No unequipped gear in your bag to sell.</div>`;
    } else {
      for (const it of sellItems) {
        const val = itemSellValue(it);
        const statTxt = it.stats
          ? Object.entries(it.stats)
              .map(([k, v]) => `+${v} ${k.toUpperCase()}`)
              .join(", ")
          : "";
        const row = document.createElement("div");
        row.style.cssText =
          "display:flex;justify-content:space-between;align-items:center;padding:6px 11px;border-radius:7px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);";
        row.innerHTML = `
          <div style="display:flex;align-items:center;gap:9px;">
            <img src="${resolveItemIcon(it)}" style="width:30px;height:30px;object-fit:contain;border-radius:5px;" />
            <div>
              <div style="font-size:12px;font-weight:700;color:#f0e4cc;">${it.name} <span style="font-size:10px;color:#9e9284;text-transform:uppercase;">(${it.rarity})</span></div>
              <div style="font-size:11px;color:#a89b87;">${statTxt || it.kind}</div>
            </div>
          </div>
          <button style="min-width:78px;padding:5px 10px;border-radius:6px;border:1px solid #6fbf73;background:rgba(36,84,42,0.75);color:#d8ffe0;font-weight:700;font-size:11px;cursor:pointer;">Sell +${val}g</button>
        `;
        row.querySelector("button")?.addEventListener("click", () => {
          const res = cb.onSell(it.id);
          statusMsg = res.message;
          renderShop();
        });
        sellList.appendChild(row);
      }
    }

    box.querySelector("[data-sell-common]")?.addEventListener("click", () => {
      const res = cb.onSellAllCommon();
      statusMsg = res.message;
      renderShop();
    });
    box.querySelector("[data-close]")?.addEventListener("click", () => close());
  }

  function renderForge(): void {
    backdrop.style.alignItems = "center";
    backdrop.style.paddingBottom = "0";
    const gold = cb.getGold();
    const upgradeables = cb.getUpgradeableItems();

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,123,56,0.45);padding-bottom:10px;margin-bottom:12px;">
        <div>
          <div style="font-size:17px;font-weight:800;letter-spacing:0.12em;color:#ff9b54;">ORIN'S TEMPERING FORGE</div>
          <div style="font-size:12px;color:#b8ad9d;margin-top:2px;">Select any weapon or armor piece to temper at the anvil (+2 STR/+2 INT/+1 DEX or +3 VIT/+1 DEX).</div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;">
          <div style="font-size:15px;font-weight:800;color:#ffd86b;">🪙 ${gold}g</div>
          <button data-close style="background:transparent;border:1px solid #6b5634;color:#f0d9a8;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px;">Close [Esc]</button>
        </div>
      </div>
      ${statusMsg ? `<div style="margin-bottom:10px;padding:7px 11px;border-radius:7px;background:rgba(255,155,84,0.16);border:1px solid rgba(255,155,84,0.45);color:#ffd8b5;font-size:12px;">${statusMsg}</div>` : ""}
      <div data-items style="display:flex;flex-direction:column;gap:8px;"></div>
    `;

    const list = box.querySelector("[data-items]") as HTMLDivElement;
    if (upgradeables.length === 0) {
      list.innerHTML = `<div style="font-size:13px;color:#b0a69a;padding:12px 4px;">You don't have any weapons or armor yet! Loot chests or buy forged gear from Vaelen first.</div>`;
    } else {
      for (const { item, equipped } of upgradeables) {
        const lv = item.upgradeLevel ?? 0;
        const cost = itemUpgradeCost(item);
        const canAfford = gold >= cost;
        const statTxt = item.stats
          ? Object.entries(item.stats)
              .map(([k, v]) => `+${v} ${k.toUpperCase()}`)
              .join(" · ")
          : "";
        const delta = gearUpgradeDelta(item);
        const bonusTxt = Object.entries(delta)
          .map(([k, v]) => `+${v} ${k.toUpperCase()}`)
          .join(", ");
        const row = document.createElement("div");
        row.style.cssText =
          "display:flex;justify-content:space-between;align-items:center;padding:10px 13px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,140,70,0.25);";
        row.innerHTML = `
          <div style="display:flex;align-items:center;gap:10px;">
            <img src="${resolveItemIcon(item)}" style="width:36px;height:36px;object-fit:contain;border-radius:6px;" />
            <div>
              <div style="font-size:14px;font-weight:700;color:#fff0e0;">
                ${item.name}
                ${equipped ? `<span style="margin-left:6px;font-size:10px;padding:1px 6px;border-radius:4px;background:rgba(126,240,156,0.18);color:#7ef09c;border:1px solid rgba(126,240,156,0.4);">EQUIPPED</span>` : `<span style="margin-left:6px;font-size:10px;color:#9e9284;">IN BAG</span>`}
              </div>
              <div style="font-size:11px;color:#d8c4a6;margin-top:2px;">Current: ${statTxt || "None"}</div>
              <div style="font-size:11px;color:#ffaa6e;margin-top:1px;">Temper to +${lv + 1}: ${bonusTxt}</div>
            </div>
          </div>
          <button ${canAfford ? "" : "disabled"} style="min-width:96px;padding:7px 12px;border-radius:7px;border:1px solid ${canAfford ? "#ff9b54" : "#444"};background:${canAfford ? "linear-gradient(180deg,#703616,#421d09)" : "#232028"};color:${canAfford ? "#ffe4c8" : "#777"};font-weight:700;font-size:12px;cursor:${canAfford ? "pointer" : "not-allowed"};">Temper ${cost}g</button>
        `;
        row.querySelector("button")?.addEventListener("click", () => {
          const res = cb.onBuy({ kind: "upgrade_item", itemId: item.id, cost });
          statusMsg = res.message;
          renderForge();
        });
        list.appendChild(row);
      }
    }
    box.querySelector("[data-close]")?.addEventListener("click", () => close());
  }

  function openShop(): void {
    mode = "shop";
    statusMsg = "";
    openedAt = performance.now();
    backdrop.style.display = "flex";
    renderShop();
  }

  function openForge(): void {
    mode = "forge";
    statusMsg = "";
    openedAt = performance.now();
    backdrop.style.display = "flex";
    renderForge();
  }

  function openDialogue(role: NpcRole, floorId: FloorId): void {
    mode = "dialogue";
    currentRole = role;
    statusMsg = "";
    openedAt = performance.now();
    currentScript = buildDialogue(role, floorId, cb.getProgression());
    activePages = currentScript.intro;
    pageIdx = 0;
    backdrop.style.display = "flex";
    renderDialogue();
  }

  function advanceDialogue(): void {
    if (mode !== "dialogue") return;
    if (pageIdx < activePages.length - 1) {
      pageIdx += 1;
      renderDialogue();
    }
  }

  function close(): void {
    mode = "closed";
    backdrop.style.display = "none";
  }

  backdrop.addEventListener(
    "click",
    (e) => {
      if (performance.now() - openedAt < 300) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
    { capture: true }
  );

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });

  return {
    openShop,
    openForge,
    openDialogue,
    advanceDialogue,
    close,
    isOpen: () => mode !== "closed",
    dispose: () => backdrop.remove(),
  };
}
