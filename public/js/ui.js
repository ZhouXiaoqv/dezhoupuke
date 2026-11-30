// ===== USER SYSTEM =====
let authToken = localStorage.getItem("poker_token") || null;
let userProfile = null;
let isRegistered = false;
let selectedGameMode = "classic";
let restoreInFlight = null;
let appInBackground = false;
let logoutUser = () => {};

const MODE_DESCS = {
  classic: "经典德州扑克，标准盲注",
  turbo: "🔥 急速模式 — 更高盲注，更少筹码，节奏更快",
  shortdeck: "🃏 短牌模式 — 去掉2-5，只有6-A共36张牌",
  highroller: "💎 高额模式 — 盲注50/100，起始筹码10000",
  allinfold: "⚡ All-in/Fold — 只能全押或弃牌，没有中间选项",
};

// ===== PLAYER VISUAL CONSTANTS =====
const PLAYER_COLORS = [
  "#4fc3f7",
  "#ff7043",
  "#66bb6a",
  "#ffd54f",
  "#ab47bc",
  "#26c6da",
];
// Illustrated avatars in public/assets/avatars/<id>.webp. Keep ids in sync with server/avatars.js.
const AVATAR_CATALOG = [
  { id: "cyber-hacker", name: "赛博黑客" },
  { id: "clockwork-gambler", name: "发条赌徒" },
  { id: "crt-mech", name: "显像管机甲" },
  { id: "heavy-cyclops", name: "重工独眼" },
  { id: "gas-technician", name: "防毒技师" },
  { id: "deep-miner", name: "深空矿工" },
  { id: "cyber-cat", name: "电子战猫" },
  { id: "cyber-spade", name: "赛博黑桃" },
  { id: "clockwork-heart", name: "发条芯片" },
  { id: "clockwork-doll", name: "发条少女" },
  { id: "neon-kitsune", name: "霓虹狐面" },
  { id: "astrolabe-duchess", name: "星盘女爵" },
  { id: "mech-butterfly", name: "机械蝶舞" },
  { id: "gear-rose", name: "玫瑰核心" },
  { id: "pearl-queen", name: "珍珠女皇" },
];
const AVATAR_BY_ID = new Map(AVATAR_CATALOG.map((a) => [a.id, a]));
const PLAYER_AVATARS = AVATAR_CATALOG.map((a) => a.id);
// Classic emoji avatars, still selectable. Keep in sync with server/avatars.js.
const EMOJI_AVATARS = [
  "🦊", "🐯", "🐻", "🦅", "🐬", "🦁", "🐼", "🐸", "🦄",
  "🐲", "👻", "🤖", "🧙", "🥷", "🎭", "💀", "🐺", "🦇",
];

function avatarImageUrl(value) {
  return AVATAR_BY_ID.has(value) ? `/assets/avatars/${value}.webp` : "";
}

// Render illustrated avatars as images and emoji avatars as text.
function renderAvatar(el, value) {
  const src = avatarImageUrl(value);
  const current = el.firstElementChild;
  if (src && el.childNodes.length === 1 && current?.getAttribute("src") === src) return;
  el.textContent = "";
  el.classList.toggle("has-avatar-img", !!src);
  if (!src) {
    el.textContent = value || "";
    return;
  }
  const img = document.createElement("img");
  img.className = "avatar-img";
  img.src = src;
  img.alt = "";
  img.draggable = false;
  el.appendChild(img);
}

// Fallback until shop:catalog arrives; the server catalog adds admin
// pricing, order, and enabled state (server/emotionCatalog.js).
const EMOTION_CATALOG = [
  { id: "coffee", emoji: "\u2615", label: "\u5496\u5561", cost: 10, charmDelta: 2 },
  { id: "rose", emoji: "\ud83c\udf39", label: "\u73ab\u7470\u82b1", cost: 5, charmDelta: 1 },
  { id: "laugh", emoji: "\ud83d\ude02", label: "\u7b11\u54ed", cost: 0, charmDelta: 0, unlimited: true },
  { id: "egg", emoji: "\ud83e\udd5a", label: "\u9e21\u86cb", cost: 5, charmDelta: -1 },
  { id: "slipper", emoji: "\ud83e\ude74", label: "\u62d6\u978b", cost: 10, charmDelta: -2 },
];
const EMOTION_BY_ID = Object.fromEntries(
  EMOTION_CATALOG.map((item) => [item.id, item]),
);

const DEFAULT_CARD_BACK = "default-blue";
const CARD_BACK_SHOP = [
  { id: "solid-white", price: 200 },
  { id: "solid-purple", price: 200 },
  { id: "solid-pink", price: 200 },
  { id: "solid-yellow", price: 200 },
  { id: "solid-magenta", price: 200 },
  { id: "solid-black", price: 200 },
  { id: "solid-beige", price: 200 },
  { id: "flag-us", price: 600 },
  { id: "flag-cn", price: 600 },
  { id: "flag-jp", price: 600 },
  { id: "flag-uk", price: 600 },
  { id: "flag-br", price: 600 },
  { id: "flag-ru", price: 600 },
  { id: "flag-fr", price: 600 },
  { id: "flag-de", price: 600 },
  {
    id: "onepiece-straw-hat",
    name: "草帽海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/straw-hat.webp",
  },
  {
    id: "onepiece-red-hair",
    name: "红发海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/red-hair.webp",
  },
  {
    id: "onepiece-heart",
    name: "红心海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/heart.webp",
  },
  {
    id: "onepiece-whitebeard",
    name: "白胡子海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/whitebeard.webp",
  },
  {
    id: "onepiece-roger",
    name: "罗杰海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/roger.webp",
  },
  {
    id: "onepiece-blackbeard",
    name: "黑胡子海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/blackbeard.webp",
  },
  {
    id: "onepiece-beasts",
    name: "百兽海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/beasts.webp",
  },
  {
    id: "onepiece-zoro",
    name: "索隆个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/zoro.webp",
  },
  {
    id: "onepiece-nami",
    name: "娜美个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/nami.webp",
  },
  {
    id: "onepiece-usopp",
    name: "乌索普个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/usopp.webp",
  },
  {
    id: "onepiece-sanji",
    name: "山治个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/sanji.webp",
  },
  {
    id: "onepiece-chopper",
    name: "乔巴个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/chopper.webp",
  },
  {
    id: "onepiece-robin",
    name: "罗宾个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/robin.webp",
  },
  {
    id: "onepiece-franky",
    name: "弗兰奇个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/franky.webp",
  },
  {
    id: "onepiece-brook",
    name: "布鲁克个人海贼旗",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/onepiece/brook.webp",
  },
  {
    id: "cute-strawberry-milk",
    name: "草莓牛奶",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/strawberry-milk.webp",
  },
  {
    id: "cute-cloud-bear",
    name: "云朵小熊",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/cloud-bear.webp",
  },
  {
    id: "cute-matcha-dango",
    name: "抹茶团子",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/matcha-dango.webp",
  },
  {
    id: "cute-lemon-soda",
    name: "柠檬汽水",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/lemon-soda.webp",
  },
  {
    id: "cute-cherry-rabbit",
    name: "樱花兔子",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/cherry-rabbit.webp",
  },
  {
    id: "cute-mint-cat",
    name: "薄荷小猫",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/mint-cat.webp",
  },
  {
    id: "cute-honey-duck",
    name: "蜂蜜小鸭",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/honey-duck.webp",
  },
  {
    id: "cute-peach-fox",
    name: "水蜜桃狐狸",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/peach-fox.webp",
  },
  {
    id: "cute-blueberry-penguin",
    name: "蓝莓企鹅",
    price: 800,
    type: "image",
    imageUrl: "assets/cardbacks/cute/blueberry-penguin.webp",
  },
  { id: "pattern-diagonal-pop", price: 400 },
  { id: "pattern-diagonal-lime", price: 400 },
  { id: "pattern-vertical-candy", price: 400 },
  { id: "pattern-vertical-ocean", price: 400 },
  { id: "pattern-diagonal-peach", price: 400 },
  { id: "pattern-diagonal-coral", price: 400 },
  { id: "pattern-vertical-electric", price: 400 },
  { id: "pattern-vertical-caramel", price: 400 },
  { id: "pattern-night-stars", price: 400 },
  { id: "pattern-geo-party", price: 400 },
  { id: "pattern-geo-retro", price: 400 },
  { id: "pattern-checker-beige", price: 400 },
  { id: "pattern-checker-red", price: 400 },
  { id: "pattern-checker-brick", price: 400 },
  { id: "pattern-checker-lava", price: 400 },
  { id: "pattern-checker-peach", price: 400 },
  { id: "pattern-checker-coral", price: 400 },
  { id: "pattern-checker-electric", price: 400 },
  { id: "pattern-checker-caramel", price: 400 },
  { id: "pattern-checker-classic-beige", price: 400 },
  { id: "pattern-checker-classic-red", price: 400 },
];
const PREMIUM_CARD_BACK_IDS = new Set(
  CARD_BACK_SHOP
    .filter((item) => item.id.startsWith("onepiece-") || item.id.startsWith("cute-"))
    .map((item) => item.id),
);
const CARD_BACK_CATALOG = [
  { id: DEFAULT_CARD_BACK, price: 0 },
  ...CARD_BACK_SHOP,
  {
    id: "dragonboat-1",
    price: 0,
    type: "image",
    imageUrl: "assets/cardbacks/dragonboat-1.png",
    name: "\u7aef\u5348\u724c\u80cc\u4e00",
  },
];
const PET_CATALOG = [
  { id: "beaver", name: "Beaver", modelUrl: "assets/pets/models/animal-beaver.glb", previewUrl: "assets/pets/previews/animal-beaver.png" },
  { id: "bee", name: "Bee", modelUrl: "assets/pets/models/animal-bee.glb", previewUrl: "assets/pets/previews/animal-bee.png" },
  { id: "bunny", name: "Bunny", modelUrl: "assets/pets/models/animal-bunny.glb", previewUrl: "assets/pets/previews/animal-bunny.png" },
  { id: "cat", name: "Cat", modelUrl: "assets/pets/models/animal-cat.glb", previewUrl: "assets/pets/previews/animal-cat.png" },
  { id: "caterpillar", name: "Caterpillar", modelUrl: "assets/pets/models/animal-caterpillar.glb", previewUrl: "assets/pets/previews/animal-caterpillar.png" },
  { id: "chick", name: "Chick", modelUrl: "assets/pets/models/animal-chick.glb", previewUrl: "assets/pets/previews/animal-chick.png" },
  { id: "cow", name: "Cow", modelUrl: "assets/pets/models/animal-cow.glb", previewUrl: "assets/pets/previews/animal-cow.png" },
  { id: "crab", name: "Crab", modelUrl: "assets/pets/models/animal-crab.glb", previewUrl: "assets/pets/previews/animal-crab.png" },
  { id: "deer", name: "Deer", modelUrl: "assets/pets/models/animal-deer.glb", previewUrl: "assets/pets/previews/animal-deer.png" },
  { id: "dog", name: "Dog", modelUrl: "assets/pets/models/animal-dog.glb", previewUrl: "assets/pets/previews/animal-dog.png" },
  { id: "elephant", name: "Elephant", modelUrl: "assets/pets/models/animal-elephant.glb", previewUrl: "assets/pets/previews/animal-elephant.png" },
  { id: "fish", name: "Fish", modelUrl: "assets/pets/models/animal-fish.glb", previewUrl: "assets/pets/previews/animal-fish.png" },
  { id: "fox", name: "Fox", modelUrl: "assets/pets/models/animal-fox.glb", previewUrl: "assets/pets/previews/animal-fox.png" },
  { id: "giraffe", name: "Giraffe", modelUrl: "assets/pets/models/animal-giraffe.glb", previewUrl: "assets/pets/previews/animal-giraffe.png" },
  { id: "hog", name: "Hog", modelUrl: "assets/pets/models/animal-hog.glb", previewUrl: "assets/pets/previews/animal-hog.png" },
  { id: "koala", name: "Koala", modelUrl: "assets/pets/models/animal-koala.glb", previewUrl: "assets/pets/previews/animal-koala.png" },
  { id: "lion", name: "Lion", modelUrl: "assets/pets/models/animal-lion.glb", previewUrl: "assets/pets/previews/animal-lion.png" },
  { id: "monkey", name: "Monkey", modelUrl: "assets/pets/models/animal-monkey.glb", previewUrl: "assets/pets/previews/animal-monkey.png" },
  { id: "panda", name: "Panda", modelUrl: "assets/pets/models/animal-panda.glb", previewUrl: "assets/pets/previews/animal-panda.png" },
  { id: "parrot", name: "Parrot", modelUrl: "assets/pets/models/animal-parrot.glb", previewUrl: "assets/pets/previews/animal-parrot.png" },
  { id: "penguin", name: "Penguin", modelUrl: "assets/pets/models/animal-penguin.glb", previewUrl: "assets/pets/previews/animal-penguin.png" },
  { id: "pig", name: "Pig", modelUrl: "assets/pets/models/animal-pig.glb", previewUrl: "assets/pets/previews/animal-pig.png" },
  { id: "polar", name: "Polar", modelUrl: "assets/pets/models/animal-polar.glb", previewUrl: "assets/pets/previews/animal-polar.png" },
  { id: "tiger", name: "Tiger", modelUrl: "assets/pets/models/animal-tiger.glb", previewUrl: "assets/pets/previews/animal-tiger.png" },
];
window.PET_CATALOG = PET_CATALOG;
let shopCatalog = null;
let holidayGifts = [];

function getCardBackDef(id) {
  return (
    CARD_BACK_CATALOG.find((item) => item.id === id) ||
    CARD_BACK_CATALOG[0]
  );
}

function syncShopCatalog(catalog) {
  if (!catalog || typeof catalog !== "object") return;
  shopCatalog = catalog;
  if (Array.isArray(catalog.cardBacks)) {
    catalog.cardBacks.forEach((item) => {
      if (!item || !item.id) return;
      const existing = CARD_BACK_CATALOG.find((entry) => entry.id === item.id);
      if (existing) Object.assign(existing, item);
      else CARD_BACK_CATALOG.push({ ...item });
    });
  }
  if (Array.isArray(catalog.pets)) {
    catalog.pets.forEach((item) => {
      if (!item || !item.id) return;
      const existing = PET_CATALOG.find((entry) => entry.id === item.id);
      if (existing) Object.assign(existing, item);
      else PET_CATALOG.push({ ...item });
    });
  }
  if (Array.isArray(catalog.emotions)) {
    catalog.emotions.forEach((item) => {
      if (!item || !item.id) return;
      const existing = EMOTION_BY_ID[item.id];
      if (existing) Object.assign(existing, item);
      else EMOTION_CATALOG.push((EMOTION_BY_ID[item.id] = { ...item }));
    });
    EMOTION_CATALOG.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (typeof EmotionFx !== "undefined") EmotionFx.preload(EMOTION_CATALOG);
  }
}

function getOwnedCardBacks(profile = userProfile) {
  const owned = Array.isArray(profile?.ownedCardBacks)
    ? profile.ownedCardBacks
    : [];
  return [...new Set([DEFAULT_CARD_BACK, ...owned])].filter((id) =>
    CARD_BACK_CATALOG.some((item) => item.id === id),
  );
}

function getEquippedCardBack(profile = userProfile) {
  const equipped = profile?.equippedCardBack || DEFAULT_CARD_BACK;
  return getOwnedCardBacks(profile).includes(equipped)
    ? equipped
    : DEFAULT_CARD_BACK;
}

function getPetDef(id) {
  return PET_CATALOG.find((item) => item.id === id) || null;
}

function getOwnedPets(profile = userProfile) {
  const owned = Array.isArray(profile?.ownedPets) ? profile.ownedPets : [];
  return [...new Set(owned)].filter((id) =>
    PET_CATALOG.some((item) => item.id === id),
  );
}

function getEquippedPet(profile = userProfile) {
  const equipped = profile?.equippedPet || "";
  return getOwnedPets(profile).includes(equipped) ? equipped : "";
}

function createPetPreview(id) {
  const def = getPetDef(id);
  const el = document.createElement("div");
  el.className = "pet-preview";
  el.dataset.pet = def?.id || "";
  if (!def) {
    el.classList.add("pet-preview-none");
    el.textContent = "\u65e0";
    return el;
  }
  const img = document.createElement("img");
  img.src = def.previewUrl;
  img.alt = def.name || def.id;
  el.appendChild(img);
  return el;
}

function getCardBackClass(id) {
  const def = getCardBackDef(id);
  return def.type === "image" ? "card-back-image" : "card-back-" + def.id;
}

function createCardBackPreview(id) {
  const el = document.createElement("div");
  el.className = "card-back-preview card-back " + getCardBackClass(id);
  el.dataset.cardBack = getCardBackDef(id).id;
  decorateCardBack(el, id);
  return el;
}

function decorateCardBack(el, id) {
  const def = getCardBackDef(id);
  const cardBackId = def.id;
  if (def.type === "image" && def.imageUrl) {
    el.classList.add("card-back-image");
    el.style.backgroundImage = `url("${def.imageUrl}")`;
    return;
  }
  if (cardBackId.startsWith("flag-")) {
    const face = document.createElement("div");
    face.className = "flag-face flag-face-" + cardBackId.slice(5);
    el.appendChild(face);
  }
  if (cardBackId === "pattern-night-stars") {
    addPatternShapes(el, [
      ["star", 20, 22, 18],
      ["star", 64, 18, 12],
      ["star", 78, 42, 15],
      ["star", 36, 57, 11],
      ["star", 60, 72, 18],
    ]);
  }
  if (cardBackId === "pattern-geo-party") {
    addPatternShapes(el, [
      ["circle", 18, 22, 22],
      ["triangle", 68, 18, 24],
      ["square", 42, 48, 20],
      ["circle", 78, 66, 18],
      ["triangle", 24, 76, 20],
    ]);
  }
  if (cardBackId === "pattern-geo-retro") {
    addPatternShapes(el, [
      ["square", 18, 20, 24],
      ["circle", 72, 26, 20],
      ["triangle", 48, 48, 26],
      ["square", 76, 72, 18],
      ["circle", 24, 76, 18],
    ]);
  }
}

function addPatternShapes(el, shapes) {
  shapes.forEach(([type, x, y, size], index) => {
    const shape = document.createElement("span");
    shape.className = "pattern-shape pattern-shape-" + type;
    shape.style.left = x + "%";
    shape.style.top = y + "%";
    shape.style.width = size + "%";
    shape.style.setProperty("--shape-index", index);
    el.appendChild(shape);
  });
}

// ===== UI HELPERS =====
function $(id) {
  return document.getElementById(id);
}
function syncTableOutfit() {
  const outfitButton = $("tableOutfitBtn");
  outfitButton.hidden = !$("table-container").classList.contains("active") ||
    MechanicalTable.enabled() || !isRegistered || isSpectator;
  if (outfitButton.hidden && $("avatarModal").classList.contains("table-outfit")) {
    closeAvatarModal();
  }
}

function showScreen(id) {
  if (id !== "table") ReceiptVisitor.close();
  document
    .querySelectorAll(".screen")
    .forEach((s) => s.classList.remove("active"));
  $("table-container").classList.remove("active", "action-active");
  if (id === "table") {
    $("table-container").classList.add("active");
    syncActionPanelOffset();
  } else {
    TableDrawers.reset();
    if (MechanicalTable.enabled()) hideActions();
    MechanicalTable.reset();
    window.Pets3D?.clear();
    $(id).classList.add("active");
  }
  syncTableOutfit();
  MobileTable.setScreen(id);
}

function toast(msg, tone = "info") {
  if ($("table-container").matches(".mechanical-table.active")) {
    MechanicalTable.notify(msg, tone);
    return;
  }
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2500);
}

function showError(msg) {
  const le = $("lobbyError");
  if (le) le.textContent = msg;
  const ce = $("createScreenError");
  if (ce) ce.textContent = msg;
}

function getCurrentPlayerName(fallback = "玩家") {
  return (
    (userProfile && userProfile.username) || Net.playerName || fallback
  );
}

function canUseTestRooms() {
  return !!Net.playerId && isRegistered && userProfile?.role === "player" && userProfile.username === "jujku";
}

function updateLobbyVisibility() {
  const loggedIn = !!(isRegistered && userProfile);
  const userArea = $("userArea");
  const topBar = $("lobbyTopBar");
  const authSection = $("authSection");
  const actionGrid = $("actionGrid");
  const joinBar = $("joinBar");
  const otherGames = $("lobbyOtherGames");
  if (userArea) userArea.style.display = loggedIn ? "" : "none";
  if (topBar) topBar.style.display = loggedIn ? "" : "none";
  if (authSection) authSection.style.display = loggedIn ? "none" : "";
  if (actionGrid) actionGrid.style.display = loggedIn ? "" : "none";
  if (joinBar) joinBar.style.display = loggedIn ? "flex" : "none";
  if (otherGames) otherGames.style.display = loggedIn ? "" : "none";
  $('emailBinding').hidden = !(loggedIn && registrationOrigin && userProfile.role === 'player' && userProfile.hasEmail === false);
  const testRooms = $("testRoomEntries");
  testRooms.hidden = !canUseTestRooms();
  if (testRooms.hidden) {
    window.MechanicalLab?.leave(false);
    if (typeof leaveLayoutTestRoom === "function") leaveLayoutTestRoom();
  }
}

// Auth tabs
function activateAuthTab(tabName) {
  document.querySelectorAll('.auth-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === tabName));
  document.querySelectorAll('.auth-form').forEach(form => form.classList.toggle('active', form.id === `${tabName}Form`));
}

document.querySelectorAll(".auth-tab").forEach((tab) => {
  tab.addEventListener('click', () => activateAuthTab(tab.dataset.tab));
});

// Login handler
$("loginBtn").addEventListener("click", async () => {
  const username = $("loginUser").value.trim();
  const password = $("loginPass").value;
  if (!username || !password) {
    showError("请输入用户名和密码");
    return;
  }
  try {
    if (!Net.connected) await Net.connect(getWsUrl());
    Net.send("user:login", { username, password });
  } catch {
    showError("无法连接到服务器");
  }
});

let registrationOrigin;
const registerMode = fetch('/api/registration', { cache: 'no-store' })
  .then(async response => {
    if (!response.ok) throw new Error('无法读取注册方式');
    const { mode, origin, retryAfterMs } = await response.json();
    if (mode === 'email') {
      const registrationUrl = new URL('/?register=1', origin);
      if (registrationUrl.origin !== location.origin && registrationUrl.protocol !== 'https:') throw new Error('注册链接无效');
      registrationOrigin = registrationUrl.origin;
      $('showPasswordRecovery').hidden = false;
      updateLobbyVisibility();
      if (registrationOrigin !== location.origin) {
        $('registrationSecureLink').href = registrationUrl.href;
        $('registrationFields').hidden = true;
        $('registrationUpgrade').hidden = false;
        return null;
      }
      if (new URLSearchParams(location.search).get('recover') === '1') activateAuthTab('recover');
    }
    $('registrationEmail').hidden = mode !== 'email';
    updateRegistrationCooldown(retryAfterMs);
    return mode;
  }).catch(() => null);

const emailCodeFlows = [
  { prefix: 'reg', request: 'requestRegistrationCode', result: 'registrationCodeResult' },
  { prefix: 'bind', request: 'requestEmailBindingCode', result: 'emailBindingCodeResult' },
  { prefix: 'recover', request: 'requestRecoveryCode', result: 'recoveryCodeResult' },
];
let emailReplyTimer;
let emailCountdownTimer;
let emailResendAt = 0;
let pendingEmailCode;

function renderEmailCodeButtons() {
  clearTimeout(emailCountdownTimer);
  const remaining = emailResendAt - performance.now();
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  for (const { prefix } of emailCodeFlows) {
    const button = $(`${prefix}SendCode`);
    button.disabled = Boolean(pendingEmailCode) || seconds > 0;
    button.textContent = pendingEmailCode === prefix ? '正在发送…'
      : seconds ? `${seconds} 秒后重发` : '发送验证码';
  }
  if (seconds) {
    emailCountdownTimer = setTimeout(renderEmailCodeButtons, remaining - (seconds - 1) * 1000);
  }
}

function updateRegistrationCooldown(retryAfterMs) {
  if (Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    emailResendAt = Math.max(emailResendAt, performance.now() + retryAfterMs);
  }
  renderEmailCodeButtons();
}

function finishEmailCode(prefix, message, retryAfterMs) {
  if (pendingEmailCode === prefix) {
    clearTimeout(emailReplyTimer);
    pendingEmailCode = null;
  }
  $(`${prefix}CodeStatus`).textContent = message;
  updateRegistrationCooldown(retryAfterMs);
}

for (const { prefix, request, result } of emailCodeFlows) {
  const status = $(`${prefix}CodeStatus`);
  $(`${prefix}SendCode`).addEventListener('click', async () => {
    const input = $(`${prefix}Email`);
    if (!input.value.trim() || !input.validity.valid) {
      status.textContent = '请输入有效的邮箱地址';
      input.focus();
      return;
    }
    const data = { email: input.value.trim() };
    if (prefix === 'bind') {
      data.password = $('bindPassword').value;
      if (!data.password) return $('bindPassword').reportValidity();
    }
    pendingEmailCode = prefix;
    status.textContent = '';
    renderEmailCodeButtons();
    try {
      if (!Net.connected) await Net.connect(getWsUrl());
      Net.send(`user:${request}`, data);
      emailReplyTimer = setTimeout(() => finishEmailCode(prefix, '暂未收到服务器响应，请稍后重试。'), 30_000);
    } catch {
      finishEmailCode(prefix, '无法连接到服务器');
    }
  });
  Net.on(`user:${result}`, ({ sent, message, retryAfterMs }) => {
    const sentMessage = prefix === 'recover' ? '如果这个邮箱已绑定账号，验证码将发送到该邮箱，10 分钟内有效。'
      : '验证码已发送，10 分钟内有效。也可查看垃圾邮件。';
    finishEmailCode(prefix, sent ? sentMessage : message, retryAfterMs ?? (sent ? 60_000 : 0));
  });
}

$('showPasswordRecovery').addEventListener('click', () => {
  if (registrationOrigin !== location.origin) return location.assign(new URL('/?recover=1', registrationOrigin));
  activateAuthTab('recover');
  $('recoverEmail').focus();
});
$('backToLogin').addEventListener('click', () => activateAuthTab('login'));

function setEmailBindingOpen(open) {
  $('emailBindingForm').hidden = !open;
  $('showEmailBinding').setAttribute('aria-expanded', String(open));
  if (open) $('bindEmail').focus();
}

$('showEmailBinding').addEventListener('click', () => {
  if (registrationOrigin !== location.origin) return location.assign(registrationOrigin);
  setEmailBindingOpen($('emailBindingForm').hidden);
});

window.addEventListener('lobby:session-cleared', () => {
  $('emailBindingForm').reset();
  $('bindCodeStatus').textContent = '';
  setEmailBindingOpen(false);
});

for (const [prefix, formId, request] of [
  ['recover', 'recoverForm', 'resetPassword'], ['bind', 'emailBindingForm', 'bindEmail'],
]) {
  $(formId).addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = {
      email: $(`${prefix}Email`).value.trim(),
      code: $(`${prefix}Code`).value.trim(),
      password: $(`${prefix}Password`).value,
    };
    const status = $(`${prefix}CodeStatus`);
    try {
      if (!Net.connected) await Net.connect(getWsUrl());
      status.textContent = '';
      Net.send(`user:${request}`, data);
    } catch {
      status.textContent = '无法连接到服务器';
    }
  });
}

Net.on('user:passwordResetResult', ({ username, message }) => {
  if (!username) return $('recoverCodeStatus').textContent = message;
  $('recoverForm').reset();
  $('recoverCodeStatus').textContent = '';
  $('loginUser').value = username;
  $('loginPass').value = '';
  activateAuthTab('login');
  $('loginPass').focus();
  toast('密码已重设，请使用新密码登录');
});

Net.on('user:emailBindingResult', ({ profile, message }) => {
  if (!profile) return $('bindCodeStatus').textContent = message;
  if (profile.username !== userProfile?.username) return;
  userProfile = profile;
  $('emailBindingForm').reset();
  $('bindCodeStatus').textContent = '';
  setEmailBindingOpen(false);
  updateUserArea();
  toast('邮箱已绑定');
});

// Register handler
$("registerBtn").addEventListener("click", async () => {
  const mode = await registerMode;
  if (!mode) return showError('无法读取注册方式，请刷新后重试');
  const username = $("regUser").value.trim();
  const password = $("regPass").value;
  if (!username) {
    showError("请输入用户名");
    return;
  }
  if (!password || password.length < 4) {
    showError("密码至少4个字符");
    return;
  }
  const email = $('regEmail').value.trim();
  const code = $('regCode').value.trim();
  if (mode === 'email' && (!email || !$('regEmail').validity.valid || !/^\d{6}$/.test(code))) {
    return showError('请填写邮箱和 6 位验证码');
  }
  try {
    if (!Net.connected) await Net.connect(getWsUrl());
    Net.send("user:register", { username, password, ...(mode === 'email' ? { email, code } : {}) });
  } catch {
    showError("无法连接到服务器");
  }
});
