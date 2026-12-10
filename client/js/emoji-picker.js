// Emoji picker: categories, search by name, and the ones you use most at the top.
import { openMenu, closeMenu, esc } from './ui.js';

// Each entry is "emoji keywords…"; the first keyword reads as the emoji's name.
const DATA = {
  Smileys: `😀 grin happy smile|😃 smiley happy|😄 smile happy joy|😁 beaming grin|😆 laughing lol|😅 sweat relief|🤣 rofl rolling laugh|😂 joy tears laugh lol|🙂 slight smile|🙃 upside down silly|😉 wink|😊 blush happy|😇 halo angel innocent|🥰 love hearts adore|😍 heart eyes love|🤩 star struck wow|😘 kiss|😋 yum tasty|😛 tongue|😜 wink tongue crazy|🤪 zany crazy|😝 squint tongue|🤑 money rich|🤗 hug|🤭 giggle oops|🤫 shush quiet secret|🤔 thinking hmm|🫡 salute respect|🤐 zip quiet|🤨 raised eyebrow sus|😐 neutral meh|😑 expressionless|😶 no mouth speechless|🫥 dotted invisible|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace awkward|😮‍💨 exhale relief|🤥 lying|😌 relieved calm|😔 pensive sad|😪 sleepy|🤤 drool|😴 sleeping tired zzz|😷 mask sick|🤒 thermometer ill|🤕 bandage hurt|🤢 nauseated|🤮 vomit|🥵 hot|🥶 cold freezing|🥴 woozy|😵 dizzy|🤯 mind blown exploding|🤠 cowboy|🥳 party celebrate|🥸 disguise|😎 cool sunglasses|🤓 nerd geek|🧐 monocle curious|😕 confused|🫤 diagonal unsure|😟 worried|🙁 frown|😮 open mouth wow|😯 hushed|😲 astonished shocked|😳 flushed embarrassed|🥺 pleading puppy eyes|🥹 holding tears touched|😦 frowning|😧 anguished|😨 fearful|😰 anxious sweat|😥 sad relieved|😢 cry sad tear|😭 sob crying|😱 scream fear|😖 confounded|😣 persevere|😞 disappointed|😓 downcast sweat|😩 weary|😫 tired|🥱 yawn bored|😤 triumph huff|😡 pout angry|😠 angry mad|🤬 cursing swear|😈 devil smiling|👿 imp angry|💀 skull dead lol|☠️ skull crossbones|💩 poop|🤡 clown|👻 ghost boo|👽 alien|🤖 robot`,
  People: `👋 wave hello hi bye|🤚 raised back hand|🖐️ hand fingers|✋ raised hand stop high five|🖖 vulcan|👌 ok perfect|🤌 pinched italian|🤏 pinch small|✌️ victory peace|🤞 fingers crossed luck|🫰 heart fingers money|🤟 love you|🤘 rock horns|🤙 call me shaka|👈 point left|👉 point right|👆 point up|👇 point down|☝️ index up|👍 thumbs up like yes good|👎 thumbs down dislike no|✊ fist|👊 punch fist bump|🤛 left fist|🤜 right fist|👏 clap applause bravo|🙌 raising hands celebrate yay|🫶 heart hands love|👐 open hands|🤲 palms up|🤝 handshake deal agree|🙏 pray please thanks|✍️ writing|💅 nail polish|💪 muscle strong flex|🦾 mechanical arm|🧠 brain smart think|👀 eyes look see|👁️ eye|👄 mouth|🫦 biting lip|👶 baby|🧒 child|👦 boy|👧 girl|🧑 person|👩 woman|👨 man|🧔 beard|👵 grandma|👴 grandpa|🙋 raising hand question|🙆 ok gesture|🙅 no gesture|🤷 shrug idk|🤦 facepalm|💁 tipping hand|🙇 bow sorry|🧑‍💻 technologist developer coder|🧑‍🎨 artist painter|🧑‍🎤 singer|🧑‍🏫 teacher|🧑‍🍳 cook chef|🧑‍🚀 astronaut|🕺 dancing man|💃 dancing woman|🏃 running|🚶 walking|👯 dancers|🧘 yoga calm`,
  Hearts: `❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|🩷 pink heart|🩵 light blue heart|💔 broken heart|❤️‍🔥 heart on fire|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid arrow|💝 heart ribbon gift|💟 heart decoration|💯 hundred perfect 100|💢 anger|💥 boom collision|💫 dizzy star|💦 sweat drops|💨 dash fast|💬 speech bubble|💭 thought bubble|💤 zzz sleep`,
  Nature: `🐶 dog|🐱 cat|🐭 mouse|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🙈 see no evil monkey|🙉 hear no evil|🙊 speak no evil|🐔 chicken|🐧 penguin|🐦 bird|🦅 eagle|🦉 owl|🦋 butterfly|🐝 bee|🐞 ladybug|🐢 turtle|🐍 snake|🐙 octopus|🐬 dolphin|🐳 whale|🦈 shark|🦄 unicorn|🐉 dragon|🌵 cactus|🌲 tree|🌴 palm|🌱 seedling grow|🌿 herb|🍀 clover luck|🍁 maple leaf|🌸 cherry blossom|🌹 rose|🌻 sunflower|🌼 blossom|🌷 tulip|🌞 sun face|🌝 moon face|🌙 crescent moon night|⭐ star|🌟 glowing star|✨ sparkles magic|⚡ lightning zap energy|🔥 fire lit hot|🌈 rainbow|☀️ sun|⛅ cloud sun|🌧️ rain|❄️ snowflake|🌊 wave ocean|🌍 earth globe world`,
  Food: `🍏 green apple|🍎 apple|🍊 orange|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🫐 blueberries|🍒 cherries|🍑 peach|🥭 mango|🍍 pineapple|🥥 coconut|🥑 avocado|🍆 eggplant|🌶️ pepper chili hot|🌽 corn|🥕 carrot|🍞 bread|🥐 croissant|🧀 cheese|🥚 egg|🍳 cooking|🥞 pancakes|🥓 bacon|🍔 burger|🍟 fries|🍕 pizza|🌭 hot dog|🥪 sandwich|🌮 taco|🌯 burrito|🍝 pasta|🍜 ramen noodles|🍲 stew|🍛 curry rice|🍣 sushi|🍤 shrimp|🍚 rice|🍦 ice cream|🍩 donut|🍪 cookie|🎂 birthday cake|🍰 cake|🧁 cupcake|🍫 chocolate|🍿 popcorn movie|☕ coffee|🍵 tea|🧃 juice|🥤 drink|🍺 beer|🍷 wine|🥂 cheers toast|🍾 champagne celebrate`,
  Activities: `🎬 clapper film movie action|🎥 movie camera film|📽️ projector|🎞️ film frames|📸 camera flash photo|📷 camera photo|🎨 art palette paint|🖌️ paintbrush|🖍️ crayon|✏️ pencil|🖊️ pen|📝 memo notes write|🎭 theatre drama masks|🎤 microphone sing|🎧 headphones music|🎼 score music|🎵 music note|🎶 notes music|🎹 piano keys|🥁 drum|🎷 saxophone|🎺 trumpet|🎸 guitar|🎻 violin|🎮 game controller|🕹️ joystick|🎲 dice|🧩 puzzle|♟️ chess|🎯 target goal|🎳 bowling|⚽ football soccer|🏀 basketball|🏈 american football|⚾ baseball|🎾 tennis|🏐 volleyball|🏓 ping pong|🥊 boxing|🏆 trophy winner|🥇 gold medal first|🥈 silver medal|🥉 bronze medal|🏅 medal|🎖️ military medal|🎉 party popper celebrate tada|🎊 confetti|🎈 balloon|🎁 gift present|🎀 ribbon|🪄 magic wand|🧵 thread|🧶 yarn knit|👗 dress fashion|👟 sneaker|👑 crown king queen|💍 ring|💄 lipstick`,
  Travel: `🚗 car|🚕 taxi|🚌 bus|🚑 ambulance|🚓 police|🏎️ race car|🏍️ motorcycle|🚲 bicycle|🛴 scooter|🚂 train|✈️ plane flight travel|🚀 rocket launch ship|🛸 ufo|🚁 helicopter|⛵ sailboat|🚢 ship|⚓ anchor|🗺️ map|🧭 compass|🏔️ mountain|🏕️ camping|🏖️ beach|🏝️ island|🏜️ desert|🏙️ city|🌃 night city|🌉 bridge|🗼 tower|🗽 statue liberty|🏠 house home|🏢 office|🏫 school|🏥 hospital|⛪ church|🕌 mosque|🎡 ferris wheel|🎢 roller coaster|🎪 circus tent|⛲ fountain|🌅 sunrise|🌄 mountain sunrise|🎆 fireworks|🎇 sparkler`,
  Objects: `💡 idea bulb light|🔦 flashlight|🕯️ candle|📱 phone mobile|💻 laptop computer|🖥️ desktop|⌨️ keyboard|🖱️ mouse|🖨️ printer|💾 floppy save|💿 cd|📀 dvd|📺 tv|📻 radio|⏰ alarm clock time|⏳ hourglass waiting|⌛ hourglass done|📅 calendar date|📆 calendar|🗓️ planner schedule|📌 pin|📍 location pin|📎 paperclip attach|✂️ scissors|🗂️ folders organize|📁 folder|📂 open folder|📄 page document|📃 page curl|📑 bookmark tabs|📊 bar chart stats|📈 chart up growth|📉 chart down|📋 clipboard|📚 books study|📖 open book read|🔖 bookmark|🏷️ label tag|💰 money bag|💵 dollar|💳 credit card|🧾 receipt|✉️ envelope mail|📧 email|📦 package box|🔒 lock|🔓 unlock|🔑 key|🔨 hammer build|🛠️ tools|⚙️ gear settings|🧰 toolbox|🧲 magnet|🔬 microscope|🔭 telescope|🩹 bandage|💊 pill|🧪 test tube experiment|🛒 cart shopping`,
  Symbols: `✅ check done yes|☑️ checkbox|✔️ check mark|❌ cross no wrong|❎ cross box|➕ plus add|➖ minus|➗ divide|✖️ multiply|❓ question|❔ white question|❗ exclamation important|‼️ double exclamation|⁉️ interrobang|⚠️ warning|🚫 prohibited no|⛔ no entry|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle|🟥 red square|🟩 green square|🟦 blue square|🔶 orange diamond|🔷 blue diamond|♻️ recycle|🔁 repeat|🔄 refresh|▶️ play|⏸️ pause|⏹️ stop|⏺️ record|⏭️ next|⏮️ previous|🔊 loud sound|🔇 mute|🔔 bell notification|🔕 bell off|🆕 new|🆗 ok|🆒 cool|🆓 free|🔝 top|🔜 soon|💲 dollar sign|©️ copyright|®️ registered|™️ trademark|#️⃣ hash|🔢 numbers|🔤 letters|🅰️ a|🅱️ b|ℹ️ info|🌐 globe web internet`,
};

const ICONS = { Recent: '🕘', Smileys: '😀', People: '👋', Hearts: '❤️', Nature: '🌿', Food: '🍕', Activities: '🎬', Travel: '✈️', Objects: '💡', Symbols: '✅' };
const CATS = Object.fromEntries(
  Object.entries(DATA).map(([cat, str]) => [cat, str.split('|').map((x) => { const [e, ...k] = x.trim().split(' '); return { e, k: k.join(' ') }; })])
);
const ALL = Object.values(CATS).flat();
const RECENT_KEY = 'atelier.emoji.recent';
const recent = () => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
};
const remember = (e) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...recent().filter((x) => x !== e)].slice(0, 24)));
  } catch {
    /* storage blocked */
  }
};
const DEFAULT_RECENT = ['👍', '❤️', '😂', '🔥', '🙏', '😍', '🎉', '👏', '😭', '✨', '💯', '🙌', '🥹', '😅', '🤝', '🎬'];

const btn = ({ e, k }) => `<button type="button" class="ep-e" data-e="${e}" title="${esc(k.split(' ')[0] || '')}" aria-label="${esc(k.split(' ')[0] || e)}">${e}</button>`;

export function openEmojiPicker(anchor, { onPick, onClose, keepOpen = true, title = 'Emoji', align = 'left' } = {}) {
  const rec = recent();
  const recentList = (rec.length ? rec : DEFAULT_RECENT).map((e) => ALL.find((x) => x.e === e) || { e, k: '' });
  const sections = [['Recent', recentList], ...Object.entries(CATS)];
  const menu = openMenu(
    anchor,
    `<div class="ep" role="dialog" aria-label="${esc(title)}">
      <div class="ep-search"><input type="search" placeholder="Search emoji" aria-label="Search emoji" autocomplete="off"></div>
      <div class="ep-body">
        ${sections
          .map(([cat, list]) => `<section class="ep-sec" data-cat="${cat}"><h4>${cat === 'Recent' ? (rec.length ? 'Recently used' : 'Popular') : cat}</h4><div class="ep-grid">${list.map(btn).join('')}</div></section>`)
          .join('')}
        <div class="ep-results" hidden><div class="ep-grid"></div><p class="ep-none" hidden>No emoji found.</p></div>
      </div>
      <nav class="ep-cats">${sections.map(([cat]) => `<button type="button" data-go="${cat}" title="${cat}" aria-label="${cat}">${ICONS[cat]}</button>`).join('')}</nav>
    </div>`,
    { align, className: 'ep-menu' }
  );
  const body = menu.querySelector('.ep-body');
  const results = menu.querySelector('.ep-results');
  const input = menu.querySelector('input');
  const cats = menu.querySelectorAll('[data-go]');
  const setActive = (cat) => cats.forEach((b) => b.classList.toggle('on', b.dataset.go === cat));
  setActive('Recent');
  if (matchMedia('(pointer: fine)').matches) setTimeout(() => input.focus(), 0);

  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    menu.querySelectorAll('.ep-sec').forEach((s) => (s.hidden = !!q));
    results.hidden = !q;
    if (!q) return;
    // Best matches first: the emoji's own name, then any exact keyword, then partial matches.
    const score = (x) => {
      const words = x.k.split(' ');
      if (words[0] === q) return 0;
      if (words.includes(q)) return 1;
      if (words[0].startsWith(q)) return 2;
      if (words.some((w) => w.startsWith(q))) return 3;
      return x.k.includes(q) ? 4 : 9;
    };
    const hits = ALL.map((x, i) => [score(x), i, x])
      .filter(([sc]) => sc < 9)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .slice(0, 80)
      .map(([, , x]) => x);
    results.querySelector('.ep-grid').innerHTML = hits.map(btn).join('');
    results.querySelector('.ep-none').hidden = !!hits.length;
    body.scrollTop = 0;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      results.querySelector('[data-e]')?.click();
    }
  });
  menu.querySelector('.ep-cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (!b) return;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    const sec = menu.querySelector(`.ep-sec[data-cat="${b.dataset.go}"]`);
    body.scrollTo({ top: sec.offsetTop - body.offsetTop, behavior: 'smooth' });
    setActive(b.dataset.go);
  });
  body.addEventListener('scroll', () => {
    if (input.value) return;
    let cur = 'Recent';
    menu.querySelectorAll('.ep-sec').forEach((s) => {
      if (s.offsetTop - body.offsetTop <= body.scrollTop + 24) cur = s.dataset.cat;
    });
    setActive(cur);
  });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-e]');
    if (!b) return;
    remember(b.dataset.e);
    onPick?.(b.dataset.e);
    if (!keepOpen) closeMenu();
  });
  // Tell the caller when the picker goes away (to put the cursor back in the message box).
  if (onClose) {
    const mo = new MutationObserver(() => {
      if (!menu.isConnected) {
        mo.disconnect();
        onClose();
      }
    });
    mo.observe(menu.parentNode || document.body, { childList: true });
  }
  return menu;
}

// "Just emoji" messages (up to three) are shown large, like stickers.
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u;
export const isJumbo = (text) => !!text && text.length <= 24 && EMOJI_ONLY.test(text.trim());
