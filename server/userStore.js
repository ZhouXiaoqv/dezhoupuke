/**
 * User Store 鈥?JSON file-based persistence for user accounts, stats, and achievements
 * Supports registered users and guest players
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PET_IDS } = require('./petCatalog');
const { isAvatarId, defaultAvatar, resolveAvatar } = require('./avatars');
const { EMOTION_CATALOG, EMOTION_BY_ID, STOCKED_EMOTION_IDS } = require('./emotionCatalog');
const { normalizeEmail } = require('./emailRegistration');
const logger = require('./logger');

const DEFAULT_DATA_FILE = path.join(require('./dataDir'), 'users.json');
const CHECKIN_TIME_ZONE = 'Asia/Shanghai';
const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_CHECKIN_REWARDS = [50, 50, 50, 50, 50, 100, 100];
const FULL_WEEK_BONUS = 200;
const DEFAULT_CARD_BACK = 'default-blue';
const MECHANICAL_ACTIONS = Object.freeze({
  avatar: { name: '丢飞', cost: 20 },
  laser: { name: '烧焦', cost: 30 },
  knock: { name: '敲桌', cost: 10 },
});
const MECHANICAL_ACTION_IDS = Object.keys(MECHANICAL_ACTIONS);
const MECHANICAL_COOLDOWN_MS = 30_000;
const SAVE_DELAY_MS = 1000;
const CARD_BACK_SHOP = [
  { id: 'solid-white', price: 200 },
  { id: 'solid-purple', price: 200 },
  { id: 'solid-pink', price: 200 },
  { id: 'solid-yellow', price: 200 },
  { id: 'solid-magenta', price: 200 },
  { id: 'solid-black', price: 200 },
  { id: 'solid-beige', price: 200 },
  { id: 'flag-us', price: 600 },
  { id: 'flag-cn', price: 600 },
  { id: 'flag-jp', price: 600 },
  { id: 'flag-uk', price: 600 },
  { id: 'flag-br', price: 600 },
  { id: 'flag-ru', price: 600 },
  { id: 'flag-fr', price: 600 },
  { id: 'flag-de', price: 600 },
  {
    id: 'onepiece-straw-hat',
    name: '草帽海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/straw-hat.webp',
  },
  {
    id: 'onepiece-red-hair',
    name: '红发海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/red-hair.webp',
  },
  {
    id: 'onepiece-heart',
    name: '红心海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/heart.webp',
  },
  {
    id: 'onepiece-whitebeard',
    name: '白胡子海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/whitebeard.webp',
  },
  {
    id: 'onepiece-roger',
    name: '罗杰海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/roger.webp',
  },
  {
    id: 'onepiece-blackbeard',
    name: '黑胡子海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/blackbeard.webp',
  },
  {
    id: 'onepiece-beasts',
    name: '百兽海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/beasts.webp',
  },
  {
    id: 'onepiece-zoro',
    name: '索隆个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/zoro.webp',
  },
  {
    id: 'onepiece-nami',
    name: '娜美个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/nami.webp',
  },
  {
    id: 'onepiece-usopp',
    name: '乌索普个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/usopp.webp',
  },
  {
    id: 'onepiece-sanji',
    name: '山治个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/sanji.webp',
  },
  {
    id: 'onepiece-chopper',
    name: '乔巴个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/chopper.webp',
  },
  {
    id: 'onepiece-robin',
    name: '罗宾个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/robin.webp',
  },
  {
    id: 'onepiece-franky',
    name: '弗兰奇个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/franky.webp',
  },
  {
    id: 'onepiece-brook',
    name: '布鲁克个人海贼旗',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/onepiece/brook.webp',
  },
  {
    id: 'cute-strawberry-milk',
    name: '草莓牛奶',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/strawberry-milk.webp',
  },
  {
    id: 'cute-cloud-bear',
    name: '云朵小熊',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/cloud-bear.webp',
  },
  {
    id: 'cute-matcha-dango',
    name: '抹茶团子',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/matcha-dango.webp',
  },
  {
    id: 'cute-lemon-soda',
    name: '柠檬汽水',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/lemon-soda.webp',
  },
  {
    id: 'cute-cherry-rabbit',
    name: '樱花兔子',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/cherry-rabbit.webp',
  },
  {
    id: 'cute-mint-cat',
    name: '薄荷小猫',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/mint-cat.webp',
  },
  {
    id: 'cute-honey-duck',
    name: '蜂蜜小鸭',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/honey-duck.webp',
  },
  {
    id: 'cute-peach-fox',
    name: '水蜜桃狐狸',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/peach-fox.webp',
  },
  {
    id: 'cute-blueberry-penguin',
    name: '蓝莓企鹅',
    price: 800,
    type: 'image',
    imageUrl: 'assets/cardbacks/cute/blueberry-penguin.webp',
  },
  { id: 'pattern-diagonal-pop', price: 400 },
  { id: 'pattern-diagonal-lime', price: 400 },
  { id: 'pattern-vertical-candy', price: 400 },
  { id: 'pattern-vertical-ocean', price: 400 },
  { id: 'pattern-diagonal-peach', price: 400 },
  { id: 'pattern-diagonal-coral', price: 400 },
  { id: 'pattern-vertical-electric', price: 400 },
  { id: 'pattern-vertical-caramel', price: 400 },
  { id: 'pattern-night-stars', price: 400 },
  { id: 'pattern-geo-party', price: 400 },
  { id: 'pattern-geo-retro', price: 400 },
  { id: 'pattern-checker-beige', price: 400 },
  { id: 'pattern-checker-red', price: 400 },
  { id: 'pattern-checker-brick', price: 400 },
  { id: 'pattern-checker-lava', price: 400 },
  { id: 'pattern-checker-peach', price: 400 },
  { id: 'pattern-checker-coral', price: 400 },
  { id: 'pattern-checker-electric', price: 400 },
  { id: 'pattern-checker-caramel', price: 400 },
  { id: 'pattern-checker-classic-beige', price: 400 },
  { id: 'pattern-checker-classic-red', price: 400 },
];
const PREMIUM_CARD_BACK_IDS = [
  'onepiece-straw-hat',
  'onepiece-red-hair',
  'onepiece-heart',
  'onepiece-whitebeard',
  'onepiece-roger',
  'onepiece-blackbeard',
  'onepiece-beasts',
  'onepiece-zoro',
  'onepiece-nami',
  'onepiece-usopp',
  'onepiece-sanji',
  'onepiece-chopper',
  'onepiece-robin',
  'onepiece-franky',
  'onepiece-brook',
  'cute-strawberry-milk',
  'cute-cloud-bear',
  'cute-matcha-dango',
  'cute-lemon-soda',
  'cute-cherry-rabbit',
  'cute-mint-cat',
  'cute-honey-duck',
  'cute-peach-fox',
  'cute-blueberry-penguin',
];
const PREMIUM_CARD_BACK_ID_SET = new Set(PREMIUM_CARD_BACK_IDS);
const CARD_BACK_IDS = new Set([DEFAULT_CARD_BACK, ...CARD_BACK_SHOP.map((item) => item.id)]);
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'adminjujku';

// ===== Achievement Definitions =====
const ACHIEVEMENTS = {
  first_win:       { name: 'First Win', desc: 'Win your first hand', icon: 'WIN' },
  ten_wins:        { name: 'Ten Wins', desc: 'Win 10 hands', icon: '10W' },
  fifty_wins:      { name: 'Fifty Wins', desc: 'Win 50 hands', icon: '50W' },
  hundred_wins:    { name: 'Hundred Wins', desc: 'Win 100 hands', icon: '100W' },
  royal_flush:     { name: 'Royal Flush', desc: 'Make a royal flush', icon: 'RF' },
  straight_flush:  { name: 'Straight Flush', desc: 'Make a straight flush', icon: 'SF' },
  four_kind:       { name: 'Four of a Kind', desc: 'Make four of a kind', icon: '4K' },
  full_house:      { name: 'Full House', desc: 'Make a full house', icon: 'FH' },
  flush:           { name: 'Flush', desc: 'Make a flush', icon: 'FL' },
  all_in_5:        { name: 'All-in x5', desc: 'Go all-in 5 times', icon: 'A5' },
  all_in_20:       { name: 'All-in x20', desc: 'Go all-in 20 times', icon: 'A20' },
  big_pot:         { name: 'Big Pot', desc: 'Win a pot over 500', icon: 'P500' },
  huge_pot:        { name: 'Huge Pot', desc: 'Win a pot over 2000', icon: 'P2K' },
  play_50:         { name: 'Play 50', desc: 'Play 50 hands', icon: 'G50' },
  play_200:        { name: 'Play 200', desc: 'Play 200 hands', icon: 'G200' },
  win_streak_3:    { name: 'Win Streak 3', desc: 'Win 3 hands in a row', icon: 'S3' },
  win_streak_5:    { name: 'Win Streak 5', desc: 'Win 5 hands in a row', icon: 'S5' },
  comeback:        { name: 'Comeback', desc: 'Win back over 1000 from under 500', icon: 'CB' },
  bluff_master:    { name: 'Bluff Master', desc: 'Win with high card', icon: 'BM' },
  first_game:      { name: 'First Game', desc: 'Finish your first game', icon: 'G1' },
};

class UserStore {
  constructor(options = {}) {
    this.users = new Map();  // username -> userData
    this.tokens = new Map(); // token -> username
    this.catalogStore = null;
    this.dataFile = options.dataFile || DEFAULT_DATA_FILE;
    this._saveTimer = null;
    this._dirty = false;
    this._writing = false;
    this._load();
    this._ensureAdminAccount();
    process.once('exit', () => this.flush());
  }

  // ===== Persistence =====
  _load() {
    try {
      if (fs.existsSync(this.dataFile)) {
        const raw = fs.readFileSync(this.dataFile, 'utf-8');
        const data = JSON.parse(raw);
        for (const u of data) {
          this._ensureAccountState(u);
          if (u.sessionToken && !u.disabled) this.tokens.set(u.sessionToken, u.username);
          this.users.set(u.username, u);
        }
        console.log(`[UserStore] Loaded ${this.users.size} users`);
      }
    } catch (err) {
      logger.error('SYS', 'userstore_load_fail', { err: err.message });
    }
  }

  // Writes are coalesced to at most one per SAVE_DELAY_MS and run off the
  // event loop; flush() writes synchronously on process exit.
  _save() {
    this._dirty = true;
    if (this._saveTimer || this._writing) return;
    this._saveTimer = setTimeout(() => this._writeAsync(), SAVE_DELAY_MS);
    this._saveTimer.unref();
  }

  _serialize() {
    return JSON.stringify([...this.users.values()], null, 2);
  }

  async _writeAsync() {
    this._saveTimer = null;
    this._dirty = false;
    this._writing = true;
    const tmpFile = this.dataFile + '.tmp';
    try {
      await fs.promises.mkdir(path.dirname(this.dataFile), { recursive: true });
      await fs.promises.writeFile(tmpFile, this._serialize(), 'utf-8');
      await fs.promises.rename(tmpFile, this.dataFile);
    } catch (err) {
      logger.error('SYS', 'userstore_save_fail', { err: err.message });
    } finally {
      this._writing = false;
      if (this._dirty) this._save();
    }
  }

  flush() {
    // An in-flight async write cannot finish once the process is exiting.
    if (!this._dirty && !this._saveTimer && !this._writing) return;
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    this._dirty = false;
    try {
      const dir = path.dirname(this.dataFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.dataFile, this._serialize(), 'utf-8');
    } catch (err) {
      logger.error('SYS', 'userstore_save_fail', { err: err.message });
    }
  }

  _hashPassword(password) {
    return crypto.createHash('sha256').update(password + 'poker_salt_2024').digest('hex');
  }

  _generateToken() {
    return crypto.randomBytes(24).toString('hex');
  }

  setCatalogStore(catalogStore) {
    this.catalogStore = catalogStore || null;
    for (const user of this.users.values()) this._ensureAccountState(user);
    this._save();
  }

  _getValidCardBackIds() {
    if (this.catalogStore && typeof this.catalogStore.getAllCardBackIds === 'function') {
      return new Set(this.catalogStore.getAllCardBackIds());
    }
    return CARD_BACK_IDS;
  }

  _getValidPetIds() {
    if (this.catalogStore && typeof this.catalogStore.getAllPetIds === 'function') {
      return new Set(this.catalogStore.getAllPetIds());
    }
    return PET_IDS;
  }

  _getCheckInDay(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: CHECKIN_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    }).formatToParts(now);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const date = `${map.year}-${map.month}-${map.day}`;
    const weekdayMap = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
    return { date, weekday: weekdayMap[map.weekday] || 1 };
  }

  _dateFromKey(dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }

  _getWeekStart(dateKey, weekday) {
    const date = this._dateFromKey(dateKey);
    date.setUTCDate(date.getUTCDate() - (weekday - 1));
    return date.toISOString().slice(0, 10);
  }

  _ensureCheckIn(user) {
    if (typeof user.coins !== 'number') user.coins = 0;
    if (!user.checkIn || typeof user.checkIn !== 'object') {
      user.checkIn = {
        lastDate: '',
        weekStart: '',
        days: [],
        fullWeekBonusWeek: '',
      };
    }
    if (!Array.isArray(user.checkIn.days)) user.checkIn.days = [];
    user.checkIn.fullWeekBonusWeek = user.checkIn.fullWeekBonusWeek || '';
  }

  _ensureCardBacks(user) {
    const validCardBackIds = this._getValidCardBackIds();
    if (!Array.isArray(user.ownedCardBacks)) user.ownedCardBacks = [];
    if (!user.ownedCardBacks.includes(DEFAULT_CARD_BACK)) {
      user.ownedCardBacks.unshift(DEFAULT_CARD_BACK);
    }
    user.ownedCardBacks = [...new Set(user.ownedCardBacks)].filter((id) =>
      typeof id === 'string' && id.trim(),
    );
    if (this.catalogStore) {
      user.ownedCardBacks = user.ownedCardBacks.filter((id) => validCardBackIds.has(id));
    }
    if (this.catalogStore && !validCardBackIds.has(user.equippedCardBack)) {
      user.equippedCardBack = DEFAULT_CARD_BACK;
    }
    if (!user.ownedCardBacks.includes(user.equippedCardBack)) {
      user.equippedCardBack = DEFAULT_CARD_BACK;
    }
  }

  _ensurePets(user) {
    const validPetIds = this._getValidPetIds();
    if (!Array.isArray(user.ownedPets)) user.ownedPets = [];
    user.ownedPets = [...new Set(user.ownedPets)].filter((id) =>
      typeof id === 'string' && id.trim() && validPetIds.has(id),
    );
    const equipped = typeof user.equippedPet === 'string' ? user.equippedPet.trim() : '';
    user.equippedPet = equipped && user.ownedPets.includes(equipped) ? equipped : '';
  }

  _ensureEmotions(user) {
    if (typeof user.charm !== 'number') user.charm = 0;
    if (!user.emotionInventory || typeof user.emotionInventory !== 'object') {
      user.emotionInventory = {};
    }
    for (const id of STOCKED_EMOTION_IDS) {
      const count = Number(user.emotionInventory[id]);
      user.emotionInventory[id] = Number.isFinite(count) && count > 0
        ? Math.floor(count)
        : 0;
    }
    for (const id of Object.keys(user.emotionInventory)) {
      if (!STOCKED_EMOTION_IDS.includes(id)) delete user.emotionInventory[id];
    }
  }

  _ensureStats(user) {
    if (!user.stats || typeof user.stats !== 'object') user.stats = {};
    const defaults = {
      handsPlayed: 0,
      handsWon: 0,
      totalWon: 0,
      totalLost: 0,
      biggestPot: 0,
      bestHand: '',
      bestHandRank: -1,
      allIns: 0,
      winStreak: 0,
      bestWinStreak: 0,
      currentStreak: 0,
    };
    for (const [key, value] of Object.entries(defaults)) {
      if (typeof value === 'number') {
        if (typeof user.stats[key] !== 'number') user.stats[key] = value;
      } else if (typeof user.stats[key] !== 'string') {
        user.stats[key] = value;
      }
    }
    if (typeof user.stats.totalProfit !== 'number') {
      user.stats.totalProfit = (user.stats.totalWon || 0) - (user.stats.totalLost || 0);
    }
  }

  _ensureAccountState(user) {
    user.role = user.role === 'admin' ? 'admin' : 'player';
    user.disabled = !!user.disabled;
    if (!Array.isArray(user.claimedHolidayGiftIds)) user.claimedHolidayGiftIds = [];
    this._ensureCheckIn(user);
    this._ensureCardBacks(user);
    this._ensurePets(user);
    this._ensureEmotions(user);
    user.mechanicalInteractionInventory = Object.fromEntries(MECHANICAL_ACTION_IDS.map(id => {
      const count = Number(user.mechanicalInteractionInventory?.[id]);
      return [id, Number.isSafeInteger(count) && count > 0 ? count : 0];
    }));
    this._ensureStats(user);
  }

  _ensureAdminAccount() {
    const existing = this.users.get(ADMIN_USERNAME);
    if (existing) {
      existing.passwordHash = this._hashPassword(ADMIN_PASSWORD);
      existing.role = 'admin';
      existing.disabled = false;
      this._ensureAccountState(existing);
      return;
    }
    const admin = {
      username: ADMIN_USERNAME,
      passwordHash: this._hashPassword(ADMIN_PASSWORD),
      role: 'admin',
      disabled: false,
      createdAt: Date.now(),
      lastLogin: Date.now(),
      sessionToken: null,
      sessionIssuedAt: null,
      avatar: 'clockwork-gambler',
      avatarColor: '#d4a840',
      coins: 0,
      charm: 0,
      emotionInventory: Object.fromEntries(STOCKED_EMOTION_IDS.map((id) => [id, 0])),
      ownedCardBacks: [DEFAULT_CARD_BACK],
      equippedCardBack: DEFAULT_CARD_BACK,
      ownedPets: [],
      equippedPet: '',
      claimedHolidayGiftIds: [],
      checkIn: { lastDate: '', weekStart: '', days: [], fullWeekBonusWeek: '' },
      stats: {
        handsPlayed: 0,
        handsWon: 0,
        totalWon: 0,
        totalLost: 0,
        totalProfit: 0,
        biggestPot: 0,
        bestHand: '',
        bestHandRank: -1,
        allIns: 0,
        winStreak: 0,
        bestWinStreak: 0,
        currentStreak: 0,
      },
      achievements: [],
      gamesPlayed: 0,
    };
    this._ensureAccountState(admin);
    this.users.set(ADMIN_USERNAME, admin);
  }

  // ===== Registration =====
  hasEmail(email) {
    email = normalizeEmail(email);
    return Boolean(email && [...this.users.values()].some(user => normalizeEmail(user.email) === email));
  }

  recoveryUsername(email) {
    email = normalizeEmail(email);
    if (!email) return null;
    const matches = [...this.users.values()].filter(user => normalizeEmail(user.email) === email);
    if (matches.length !== 1 || matches[0].disabled || matches[0].role === 'admin') return null;
    return matches[0].username;
  }

  emailBindingError(username, email, password) {
    const user = this.users.get(username);
    if (!user || user.disabled || user.role === 'admin') return '当前账号无法绑定邮箱';
    if (normalizeEmail(user.email)) return '当前账号已绑定邮箱';
    if (!normalizeEmail(email)) return '请输入有效的邮箱地址';
    if (typeof password !== 'string' || user.passwordHash !== this._hashPassword(password)) return '当前密码不正确';
    if (this.hasEmail(email)) return '这个邮箱已用于其他账号';
    return null;
  }

  bindEmail(username, email, password) {
    const error = this.emailBindingError(username, email, password);
    if (error) return { error };
    const user = this.users.get(username);
    user.email = normalizeEmail(email);
    this._save();
    return { profile: this._sanitize(user) };
  }

  resetPassword(email, username, password) {
    if (!username || this.recoveryUsername(email) !== username) return { error: '验证码不正确或已失效' };
    if (typeof password !== 'string' || password.length < 4 || password.length > 20) {
      return { error: '新密码须为 4–20 个字符' };
    }
    const user = this.users.get(username);
    user.passwordHash = this._hashPassword(password);
    if (user.sessionToken) this.tokens.delete(user.sessionToken);
    user.sessionToken = null;
    user.sessionIssuedAt = null;
    this._save();
    return { username };
  }

  register(username, password, email) {
    username = typeof username === 'string' ? username.trim() : '';
    if (!username || username.length < 1 || username.length > 12) {
      return { error: 'Username must be 1-12 characters' };
    }
    if (typeof password !== 'string' || password.length < 4) {
      return { error: 'Password must be at least 4 characters' };
    }
    if (this.users.has(username)) {
      return { error: 'Username already registered' };
    }
    if (email != null) {
      email = normalizeEmail(email);
      if (!email) return { error: '请输入有效的邮箱地址' };
      if (this.hasEmail(email)) return { error: '这个邮箱已用于其他账号' };
    }

    const user = {
      username,
      ...(email ? { email } : {}),
      passwordHash: this._hashPassword(password),
      role: 'player',
      disabled: false,
      createdAt: Date.now(),
      lastLogin: Date.now(),
      sessionToken: null,
      sessionIssuedAt: null,
      avatar: defaultAvatar(username),  // Vector avatar id from server/avatars.js
      avatarColor: '#4fc3f7',  // Selected color
      coins: 0,
      charm: 0,
      emotionInventory: Object.fromEntries(STOCKED_EMOTION_IDS.map((id) => [id, 0])),
      ownedCardBacks: [DEFAULT_CARD_BACK],
      equippedCardBack: DEFAULT_CARD_BACK,
      ownedPets: [],
      equippedPet: '',
      checkIn: {
        lastDate: '',
        weekStart: '',
        days: [],
        fullWeekBonusWeek: '',
      },
      stats: {
        handsPlayed: 0,
        handsWon: 0,
        totalWon: 0,
        totalLost: 0,
        totalProfit: 0,
        biggestPot: 0,
        bestHand: '',
        bestHandRank: -1,
        allIns: 0,
        winStreak: 0,
        bestWinStreak: 0,
        currentStreak: 0,
      },
      achievements: [],
      gamesPlayed: 0,
      claimedHolidayGiftIds: [],
    };

    this.users.set(username, user);
    const token = this._issueSession(user);
    this._save();

    return { token, username, profile: this._sanitize(user) };
  }

  // ===== Login =====
  login(username, password) {
    username = (username || '').trim();
    const user = this.users.get(username);
    if (!user) return { error: 'User not found' };
    this._ensureAccountState(user);
    if (user.disabled) return { error: 'Account disabled' };
    if (user.passwordHash !== this._hashPassword(password)) {
      return { error: 'Incorrect password' };
    }
    user.lastLogin = Date.now();
    const token = this._issueSession(user);
    this._save();

    return { token, username, profile: this._sanitize(user) };
  }

  // ===== Token Validation =====
  sessionIdentity(token) {
    const username = this.tokens.get(token);
    const user = this.users.get(username);
    if (!user || user.disabled || user.sessionToken !== token) return null;
    return { id: `lobby-${Buffer.from(user.username).toString('base64url')}`, name: user.username };
  }

  validateToken(token) {
    if (!token) return null;
    const username = this.tokens.get(token);
    if (!username) return null;
    const user = this.users.get(username);
    if (!user || user.sessionToken !== token) return null;
    this._ensureAccountState(user);
    if (user.disabled) return null;
    user.lastLogin = Date.now();
    user.sessionIssuedAt = Date.now();
    this.tokens.set(token, username);
    this._save();
    return { username, profile: this._sanitize(user) };
  }

  // ===== Daily Check-in =====
  applyDailyCheckIn(username) {
    const user = this.users.get(username);
    if (!user) return null;
    this._ensureAccountState(user);
    if (user.role === 'admin') return null;

    const today = this._getCheckInDay();
    const weekStart = this._getWeekStart(today.date, today.weekday);
    if (user.checkIn.lastDate === today.date) {
      return null;
    }

    if (user.checkIn.weekStart !== weekStart) {
      user.checkIn.weekStart = weekStart;
      user.checkIn.days = [];
      user.checkIn.fullWeekBonusWeek = '';
    }

    if (!user.checkIn.days.includes(today.date)) {
      user.checkIn.days.push(today.date);
      user.checkIn.days.sort();
    }
    user.checkIn.lastDate = today.date;

    const dailyReward = DAILY_CHECKIN_REWARDS[today.weekday - 1] || 50;
    let bonus = 0;
    if (
      user.checkIn.days.length >= 7 &&
      user.checkIn.fullWeekBonusWeek !== weekStart
    ) {
      bonus = FULL_WEEK_BONUS;
      user.checkIn.fullWeekBonusWeek = weekStart;
    }

    const totalReward = dailyReward + bonus;
    user.coins += totalReward;
    const emotionRewards = {};
    for (const id of STOCKED_EMOTION_IDS) {
      user.emotionInventory[id] += 1;
      emotionRewards[id] = 1;
    }
    for (const id of MECHANICAL_ACTION_IDS) user.mechanicalInteractionInventory[id] += 1;
    this._save();

    return {
      date: today.date,
      weekday: today.weekday,
      dailyReward,
      bonus,
      totalReward,
      coins: user.coins,
      emotionRewards,
      emotionInventory: { ...user.emotionInventory },
      mechanicalInteractionReward: 1,
      weekStart,
      checkedDays: [...user.checkIn.days],
      fullWeek: bonus > 0,
      profile: this._sanitize(user),
    };
  }

  // ===== Record Game Result =====
  recordGame(username, data) {
    const user = this.users.get(username);
    if (!user) return { newAchievements: [] };
    this._ensureAccountState(user);

    const s = user.stats;
    const amount = Number(data.amount || 0);
    const net = Number.isFinite(Number(data.net))
      ? Number(data.net)
      : data.won
        ? amount
        : -Number(data.amount || 0);
    s.handsPlayed++;
    user.gamesPlayed = (user.gamesPlayed || 0) + 1;
    s.totalProfit += net;
    if (net < 0) s.totalLost += Math.abs(net);

    if (data.won) {
      s.handsWon++;
      s.totalWon += amount;
      s.currentStreak = (s.currentStreak || 0) + 1;
      if (s.currentStreak > (s.bestWinStreak || 0)) {
        s.bestWinStreak = s.currentStreak;
      }
      if (amount > s.biggestPot) {
        s.biggestPot = amount;
      }
    } else {
      s.currentStreak = 0;
    }

    if (data.allIn) s.allIns = (s.allIns || 0) + 1;

    if (data.handRank > s.bestHandRank) {
      s.bestHandRank = data.handRank;
      s.bestHand = data.handName || '';
    }

    // Check achievements
    const newAchievements = this._checkAchievements(user, data);
    this._save();

    return { newAchievements, profile: this._sanitize(user) };
  }


  // ===== Update Avatar =====
  updateAvatar(username, avatar, color) {
    const user = this.users.get(username);
    if (!user) return null;
    if (isAvatarId(avatar)) user.avatar = avatar;
    if (color) user.avatarColor = color;
    this._save();
    return { avatar: resolveAvatar(user.avatar, user.username), avatarColor: user.avatarColor };
  }

  buyCardBack(username, cardBackId) {
    const user = this.users.get(username);
    if (!user) return { error: 'User not found' };
    this._ensureAccountState(user);
    if (user.disabled || user.role !== 'player') return { error: 'Permission denied' };

    if (PREMIUM_CARD_BACK_ID_SET.has(cardBackId)) {
      return { error: 'Card back not found' };
    }
    const item = this.catalogStore
      ? this.catalogStore.getShopItem(cardBackId)
      : CARD_BACK_SHOP.find((entry) => entry.id === cardBackId);
    if (!item) return { error: 'Card back not found' };
    const resolvedCardBackId = item.cardBackId || item.id;
    if (user.ownedCardBacks.includes(resolvedCardBackId)) {
      return { error: 'Card back already owned' };
    }
    if (user.coins < item.price) {
      return { error: 'Not enough coins' };
    }

    user.coins -= item.price;
    user.ownedCardBacks.push(resolvedCardBackId);
    this._save();
    return {
      id: resolvedCardBackId,
      price: item.price,
      profile: this._sanitize(user),
    };
  }

  buyBlindBox(username, boxId, rng = Math.random) {
    const user = this.users.get(username);
    if (!user) return { error: 'User not found' };
    this._ensureAccountState(user);
    if (user.disabled || user.role !== 'player') return { error: 'Permission denied' };
    if (!this.catalogStore) return { error: 'Shop not ready' };

    const box = this.catalogStore.getBlindBox(boxId || 'cardback-blindbox');
    if (!box) return { error: 'Blind box not found' };
    if (box.dropType === 'pet') {
      return this.buyPetBlindBox(username, box.id, rng);
    }
    const pool = this.catalogStore.getCardBackBlindBoxDropPool(box, user.ownedCardBacks);
    if (pool.length === 0) return { error: 'No available card backs in blind box' };
    if (user.coins < box.price) return { error: 'Not enough coins' };

    const index = Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)));
    const picked = pool[index];
    user.coins -= box.price;
    user.ownedCardBacks.push(picked.cardBackId);
    this._ensureAccountState(user);
    this._save();
    return {
      blindBox: box,
      cardBackId: picked.cardBackId,
      price: box.price,
      pool: pool.map((item) => item.cardBackId),
      profile: this._sanitize(user),
    };
  }

  buyPetBlindBox(username, boxId = 'pet-blindbox', rng = Math.random) {
    const user = this.users.get(username);
    if (!user) return { error: 'User not found' };
    this._ensureAccountState(user);
    if (user.disabled || user.role !== 'player') return { error: 'Permission denied' };
    if (!this.catalogStore) return { error: 'Shop not ready' };

    const box = this.catalogStore.getBlindBox(boxId || 'pet-blindbox');
    if (!box || box.dropType !== 'pet') return { error: 'Blind box not found' };
    const pool = this.catalogStore.getPetBlindBoxDropPool(user.ownedPets);
    if (pool.length === 0) return { error: '宠物已收集完' };
    if (user.coins < box.price) return { error: 'Not enough coins' };

    const index = Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)));
    const picked = pool[index];
    user.coins -= box.price;
    user.ownedPets.push(picked.id);
    this._ensureAccountState(user);
    this._save();
    return {
      blindBox: box,
      rewardType: 'pet',
      petId: picked.id,
      price: box.price,
      pool: pool.map((item) => item.id),
      profile: this._sanitize(user),
    };
  }

  updateCardBack(username, cardBackId) {
    const user = this.users.get(username);
    if (!user) return { error: 'User not found' };
    this._ensureAccountState(user);
    const nextId = cardBackId || DEFAULT_CARD_BACK;
    if (!this._getValidCardBackIds().has(nextId)) return { error: 'Card back not found' };
    if (!user.ownedCardBacks.includes(nextId)) {
      return { error: 'Card back not owned' };
    }
    user.equippedCardBack = nextId;
    this._save();
    return {
      equippedCardBack: user.equippedCardBack,
      ownedCardBacks: [...user.ownedCardBacks],
      profile: this._sanitize(user),
    };
  }

  updatePet(username, petId) {
    const user = this.users.get(username);
    if (!user) return { error: 'User not found' };
    this._ensureAccountState(user);
    const nextId = String(petId || '').trim();
    if (!nextId) {
      user.equippedPet = '';
      this._save();
      return {
        equippedPet: '',
        ownedPets: [...user.ownedPets],
        profile: this._sanitize(user),
      };
    }
    if (!this._getValidPetIds().has(nextId)) return { error: '宠物不存在' };
    if (!user.ownedPets.includes(nextId)) return { error: '尚未拥有该宠物' };
    user.equippedPet = nextId;
    this._save();
    return {
      equippedPet: user.equippedPet,
      ownedPets: [...user.ownedPets],
      profile: this._sanitize(user),
    };
  }

  mechanicalInteractionState(username, now = Date.now()) {
    const user = this.users.get(username);
    if (!user || user.disabled || user.role === 'admin') return null;
    return {
      remainingMs: Math.max(0, (user.mechanicalCooldownUntil ?? 0) - now),
      cooldownMs: MECHANICAL_COOLDOWN_MS,
      actions: Object.entries(MECHANICAL_ACTIONS).map(([id, action]) => ({ id, ...action })),
    };
  }

  saveKeepsake(username, record) {
    const user = this.users.get(username);
    if (!user || user.role === 'admin') return false;
    const records = user.keepsakeReceipts ??= [];
    if (records.some(item => item.id === record.id)) return false;
    records.unshift(record);
    this._save();
    return true;
  }

  getKeepsake(username, id) {
    return this.users.get(username)?.keepsakeReceipts?.find(record => record.id === id);
  }

  getKeepsakeShowcase(username) {
    const user = this.users.get(username);
    const records = user?.keepsakeReceipts ?? [];
    const pinnedRecords = [];
    const seen = new Set();
    const pinnedTicketIds = Array.from({ length: 4 }, (_, index) => {
      const id = user?.pinnedTicketIds?.[index];
      if (typeof id !== 'string' || seen.has(id)) return null;
      const record = records.find(entry => entry.id === id);
      if (!record) return null;
      seen.add(id);
      pinnedRecords.push(record);
      return id;
    });
    return { pinnedTicketIds, pinnedRecords };
  }

  setKeepsakePinned(username, id, pinned) {
    const user = this.users.get(username);
    const showcase = this.getKeepsakeShowcase(username);
    if (!user || user.role === 'admin' || !this.getKeepsake(username, id)) {
      return { ...showcase, error: '收藏柜中没有这张票据' };
    }
    const { pinnedTicketIds } = showcase;
    const current = pinnedTicketIds.indexOf(id);
    if (pinned === (current !== -1)) return showcase;
    const index = pinned ? pinnedTicketIds.indexOf(null) : current;
    if (index === -1) return { ...showcase, error: '置顶展位已满（4/4），请先取消置顶其他票据' };
    pinnedTicketIds[index] = pinned ? id : null;
    user.pinnedTicketIds = pinnedTicketIds;
    this._save();
    return this.getKeepsakeShowcase(username);
  }

  listKeepsakes(username, after) {
    const records = this.users.get(username)?.keepsakeReceipts ?? [];
    const start = after ? records.findIndex(record => record.id === after) + 1 : 0;
    const page = records.slice(start, start + 24);
    return { records: page, next: start + page.length < records.length ? page.at(-1).id : null,
      total: records.length, ...this.getKeepsakeShowcase(username) };
  }

  visitKeepsakes(username, includeArchive, after) {
    const records = this.users.get(username)?.keepsakeReceipts ?? [];
    const archive = this.listKeepsakes(username, after);
    const ranks = new Map([['皇家同花顺', 'ROYAL_FLUSH'], ['同花顺', 'STRAIGHT_FLUSH'],
      ['四条', 'FOUR_OF_A_KIND'], ['大底池制霸', 'MASSIVE_POT']]);
    const counts = Object.fromEntries([...ranks.values()].map(rank => [rank, 0]));
    for (const record of records) {
      const rank = record.triggerType || ranks.get(record.stamp);
      if (Object.hasOwn(counts, rank)) counts[rank]++;
    }
    // Archived hole cards include private cards revealed only to the owner.
    // Only unfolded showdown cards and public settlement fields are shared.
    const project = ({ id, ownerId, triggerType, stamp, net, recordedAt, snapshot, settlement }) => {
      const { handNum, phase, pot, community, dealerIdx, sbIdx, bbIdx } = snapshot;
      return {
        id, ownerId, triggerType, stamp, net, recordedAt, roomCode: '公开档案',
        snapshot: {
          handNum, phase, pot, community, dealerIdx, sbIdx, bbIdx,
          players: snapshot.players.map(({ id, name, folded, handRank, totalBet, delta, hand }) => ({
            id, name, folded, handRank, totalBet, delta, hand: phase === 'showdown' && !folded ? hand : [],
          })),
        },
        settlement: {
          winners: settlement.winners.map(({ id, name, hand, amount }) => ({ id, name, amount, hand })),
          refunds: settlement.refunds.map(({ id, amount }) => ({ id, amount })),
        },
      };
    };
    const pinned = archive.pinnedTicketIds.some(Boolean);
    const showcase = pinned
      ? archive.pinnedTicketIds.map(id => archive.pinnedRecords.find(record => record.id === id) ?? null)
      : Array.from({ length: 4 }, (_, index) => records[index] ?? null);
    return { total: archive.total, counts, pinned, showcase: showcase.map(record => record && project(record)),
      records: includeArchive ? archive.records.map(project) : [], next: includeArchive ? archive.next : null };
  }

  removeKeepsake(username, id) {
    const user = this.users.get(username);
    const records = user?.keepsakeReceipts;
    const index = records?.findIndex(record => record.id === id);
    if (!(index >= 0)) return false;
    records.splice(index, 1);
    user.pinnedTicketIds = this.getKeepsakeShowcase(username).pinnedTicketIds;
    this._save();
    return true;
  }

  chargeMechanicalInteraction(username, actionId) {
    if (typeof actionId !== 'string' || !Object.hasOwn(MECHANICAL_ACTIONS, actionId)) return { error: '未知的机械互动' };
    const user = this.users.get(username);
    if (!user || user.disabled || user.role === 'admin') return { error: '账号无法发起互动' };
    const now = Date.now();
    if ((user.mechanicalCooldownUntil ?? 0) > now) return { error: '机械互动还在冷却' };
    const cost = MECHANICAL_ACTIONS[actionId].cost;
    this._ensureAccountState(user);
    if (user.mechanicalInteractionInventory[actionId] > 0) {
      user.mechanicalInteractionInventory[actionId] -= 1;
    } else {
      if (user.coins < cost) return { error: '账号金币不足' };
      user.coins -= cost;
    }
    user.mechanicalCooldownUntil = now + MECHANICAL_COOLDOWN_MS;
    this._save();
    return { profile: this._sanitize(user) };
  }

  sendEmotion(fromUsername, toUsername, emotionId) {
    const sender = this.users.get(fromUsername);
    const target = toUsername === null ? null : this.users.get(toUsername);
    if (!sender || target === undefined) return { error: 'User not found' };
    if (sender.disabled || target?.disabled) return { error: 'User not found' };
    if (fromUsername === toUsername) return { error: 'Cannot send emotion to yourself' };

    this._ensureAccountState(sender);
    if (target) this._ensureAccountState(target);

    const emotion = this.catalogStore
      ? this.catalogStore.getEmotion(emotionId)
      : EMOTION_BY_ID.get(emotionId);
    if (!emotion) return { error: 'Emotion not found' };
    if (emotion.enabled === false) return { error: '该表情已下架' };

    let usedInventory = false;
    let purchased = false;
    if (!emotion.unlimited) {
      if ((sender.emotionInventory[emotion.id] || 0) > 0) {
        sender.emotionInventory[emotion.id] -= 1;
        usedInventory = true;
      } else {
        if (sender.coins < emotion.cost) return { error: 'Not enough coins' };
        sender.coins -= emotion.cost;
        purchased = true;
      }
    }

    if (target) target.charm += emotion.charmDelta || 0;
    this._save();

    const { enabled, order, ...publicEmotion } = emotion;
    return {
      emotion: publicEmotion,
      usedInventory,
      purchased,
      senderProfile: this._sanitize(sender),
      targetProfile: target ? this._sanitize(target) : null,
      senderPublic: this._publicProfile(sender),
      targetPublic: target ? this._publicProfile(target) : null,
    };
  }

  applyHolidayGift(username, gift) {
    const user = this.users.get(username);
    if (!user) return { error: 'User not found' };
    this._ensureAccountState(user);
    if (user.disabled || user.role !== 'player') return { error: 'Permission denied' };
    if (!gift || !gift.id) return { error: 'Gift not found' };
    if (user.claimedHolidayGiftIds.includes(gift.id)) return { error: 'Gift already claimed' };

    const granted = [];
    const skipped = [];
    for (const reward of gift.rewards || []) {
      if (reward.type === 'coins') {
        const amount = Math.max(0, Math.floor(Number(reward.amount || 0)));
        if (amount > 0) {
          user.coins += amount;
          granted.push({ type: 'coins', amount });
        }
      } else if (reward.type === 'emotion') {
        const id = reward.id || reward.emotionId;
        const amount = Math.max(0, Math.floor(Number(reward.amount || 0)));
        if (STOCKED_EMOTION_IDS.includes(id) && amount > 0) {
          user.emotionInventory[id] = (user.emotionInventory[id] || 0) + amount;
          granted.push({ type: 'emotion', id, amount });
        }
      } else if (reward.type === 'cardBack') {
        const id = reward.id || reward.cardBackId;
        if (this._getValidCardBackIds().has(id) && !user.ownedCardBacks.includes(id)) {
          user.ownedCardBacks.push(id);
          granted.push({ type: 'cardBack', id, amount: 1 });
        } else {
          const duplicate = { type: 'cardBack', id, amount: 1, duplicate: true };
          granted.push(duplicate);
          skipped.push({ ...duplicate, reason: 'owned' });
        }
      }
    }

    user.claimedHolidayGiftIds.push(gift.id);
    this._ensureAccountState(user);
    this._save();
    return {
      gift: { id: gift.id, name: gift.name },
      rewards: granted,
      skipped,
      profile: this._sanitize(user),
    };
  }

  listUsers() {
    return [...this.users.values()]
      .map((user) => {
        this._ensureAccountState(user);
        return {
          username: user.username,
          role: user.role,
          disabled: !!user.disabled,
          createdAt: user.createdAt,
          lastLogin: user.lastLogin,
          coins: user.coins || 0,
          handsPlayed: user.stats?.handsPlayed || 0,
        };
      })
      .sort((a, b) => String(a.username).localeCompare(String(b.username)));
  }

  disableUser(username, actorUsername) {
    const target = this.users.get(String(username || '').trim());
    if (!target) return { error: 'User not found' };
    this._ensureAccountState(target);
    if (target.role === 'admin') return { error: 'Cannot delete admin account' };
    if (target.username === actorUsername) return { error: 'Cannot delete current account' };
    target.disabled = true;
    if (target.sessionToken) this.tokens.delete(target.sessionToken);
    target.sessionToken = null;
    target.sessionIssuedAt = null;
    this._save();
    return { user: { username: target.username, disabled: true } };
  }

  isAdmin(username) {
    const user = this.users.get(username);
    if (!user) return false;
    this._ensureAccountState(user);
    return user.role === 'admin' && !user.disabled;
  }

  isPlayer(username) {
    const user = this.users.get(username);
    if (!user) return false;
    this._ensureAccountState(user);
    return user.role === 'player' && !user.disabled;
  }

  // ===== Achievement Checking =====
  _checkAchievements(user, data) {
    const s = user.stats;
    const newOnes = [];

    function check(id, condition) {
      if (condition && !user.achievements.includes(id)) {
        user.achievements.push(id);
        newOnes.push({ id, ...ACHIEVEMENTS[id] });
      }
    }

    // Win-based
    check('first_win', data.won && s.handsWon >= 1);
    check('ten_wins', s.handsWon >= 10);
    check('fifty_wins', s.handsWon >= 50);
    check('hundred_wins', s.handsWon >= 100);

    // Hand type
    check('royal_flush', data.handRank === 9);
    check('straight_flush', data.handRank === 8);
    check('four_kind', data.handRank === 7);
    check('full_house', data.handRank === 6);
    check('flush', data.handRank === 5);

    // All-in
    check('all_in_5', s.allIns >= 5);
    check('all_in_20', s.allIns >= 20);

    // Pot size
    check('big_pot', data.won && data.amount >= 500);
    check('huge_pot', data.won && data.amount >= 2000);

    // Play count
    check('play_50', s.handsPlayed >= 50);
    check('play_200', s.handsPlayed >= 200);

    // Win streak
    check('win_streak_3', s.currentStreak >= 3);
    check('win_streak_5', s.currentStreak >= 5);

    // Comeback
    check('comeback', data.won && data.stackBefore < 500 && data.amount >= 1000);

    // Bluff master (won with high card)
    check('bluff_master', data.won && data.handRank === 0);

    // First game
    check('first_game', s.handsPlayed >= 1);

    return newOnes;
  }

  // ===== Get Profile =====
  getProfile(username) {
    const user = this.users.get(username);
    if (!user) return null;
    this._ensureAccountState(user);
    return this._sanitize(user);
  }

  getPublicProfile(username) {
    const user = this.users.get(username);
    if (!user) return null;
    this._ensureAccountState(user);
    return this._publicProfile(user);
  }

  // ===== Leaderboard =====
  getLeaderboard(sortBy = 'totalWon', limit = 20) {
    const list = [...this.users.values()].filter((user) => user.role !== 'admin' && !user.disabled);
    for (const user of list) this._ensureAccountState(user);
    const statKey = sortBy === 'totalWon' ? 'totalProfit' : sortBy;
    list.sort((a, b) => (b.stats[statKey] || 0) - (a.stats[statKey] || 0));
    return list.slice(0, limit).map((u, i) => ({
      rank: i + 1,
      name: u.username,
      handsPlayed: u.stats.handsPlayed,
      handsWon: u.stats.handsWon,
      winRate: u.stats.handsPlayed > 0 ? Math.round(u.stats.handsWon / u.stats.handsPlayed * 100) : 0,
      totalWon: u.stats.totalProfit,
      totalProfit: u.stats.totalProfit,
      charm: u.charm || 0,
      biggestPot: u.stats.biggestPot,
      bestHand: u.stats.bestHand || '-',
      allIns: u.stats.allIns || 0,
      achievementCount: u.achievements.length,
    }));
  }

  // Remove private fields
  _sanitize(user) {
    this._ensureAccountState(user);
    return {
      username: user.username,
      role: user.role || 'player',
      hasEmail: Boolean(normalizeEmail(user.email)),
      disabled: !!user.disabled,
      createdAt: user.createdAt,
      lastLogin: user.lastLogin,
      avatar: resolveAvatar(user.avatar, user.username),
      avatarColor: user.avatarColor || '#4fc3f7',
      coins: typeof user.coins === 'number' ? user.coins : 0,
      charm: typeof user.charm === 'number' ? user.charm : 0,
      emotionInventory: { ...user.emotionInventory },
      mechanicalInteractionInventory: { ...user.mechanicalInteractionInventory },
      ownedCardBacks: [...user.ownedCardBacks],
      equippedCardBack: user.equippedCardBack || DEFAULT_CARD_BACK,
      ownedPets: [...user.ownedPets],
      equippedPet: user.equippedPet || '',
      checkIn: user.checkIn
        ? {
            lastDate: user.checkIn.lastDate || '',
            weekStart: user.checkIn.weekStart || '',
            days: Array.isArray(user.checkIn.days) ? [...user.checkIn.days] : [],
            fullWeekBonusWeek: user.checkIn.fullWeekBonusWeek || '',
          }
        : { lastDate: '', weekStart: '', days: [], fullWeekBonusWeek: '' },
      stats: { ...user.stats },
      achievements: user.achievements.map(id => ({ id, ...ACHIEVEMENTS[id] })),
      gamesPlayed: user.gamesPlayed || 0,
      claimedHolidayGiftIds: [...user.claimedHolidayGiftIds],
    };
  }

  _publicProfile(user) {
    this._ensureAccountState(user);
    const s = user.stats;
    return {
      username: user.username,
      avatar: resolveAvatar(user.avatar, user.username),
      avatarColor: user.avatarColor || '#4fc3f7',
      pet: user.equippedPet || '',
      charm: user.charm || 0,
      stats: {
        handsPlayed: s.handsPlayed || 0,
        handsWon: s.handsWon || 0,
        winRate: s.handsPlayed > 0 ? Math.round((s.handsWon / s.handsPlayed) * 100) : 0,
        totalProfit: s.totalProfit || 0,
      },
    };
  }

  // Get all achievement definitions
  static getAllAchievements() {
    return ACHIEVEMENTS;
  }

  _issueSession(user) {
    if (user.sessionToken) this.tokens.delete(user.sessionToken);
    const token = this._generateToken();
    user.sessionToken = token;
    user.sessionIssuedAt = Date.now();
    this.tokens.set(token, user.username);
    return token;
  }
}

module.exports = {
  UserStore,
  ACHIEVEMENTS,
  CARD_BACK_SHOP,
  PREMIUM_CARD_BACK_IDS,
  DEFAULT_CARD_BACK,
  EMOTION_CATALOG,
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
};
