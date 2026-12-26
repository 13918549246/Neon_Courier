/* 《霓虹快递：午夜派送》 Neon Courier - 游戏逻辑
 * 遵循 Poki SDK 规范：init / gameStart / gameEnd / gamePause / gameResume
 * gameplayStart / gameplayStop / commercialBreak / rewardedBreak
 * 广告仅在"结算点击下一单前""订单超时延时""包裹损坏修复"等非紧张时机触发。
 */
(function () {
  'use strict';

  // ============ Poki SDK 封装（stub 兜底，保证非 Poki 环境也能完整游玩） ============
  var Poki = {
    ok: false,
    resolve: function () {
      // 返回真实 SDK 或 null（async 脚本可能尚未就绪）
      if (typeof PokiSDK !== 'undefined' && PokiSDK && typeof PokiSDK.init === 'function') return PokiSDK;
      return null;
    },
    init: async function () {
      var s = this.resolve();
      if (!s) return;
      try { await s.init(); this.ok = true; } catch (e) { this.ok = false; }
    },
    _call: function (fn) { if (this.ok) { var s = this.resolve(); if (s && s[fn]) try { s[fn](); } catch (e) {} } },
    gameStart: function () { this._call('gameStart'); },
    gameEnd: function () { this._call('gameEnd'); },
    gamePause: function () { this._call('gamePause'); },
    gameResume: function () { this._call('gameResume'); },
    gameplayStart: function () { this._call('gameplayStart'); },
    gameplayStop: function () { this._call('gameplayStop'); },
    commercialBreak: async function () {
      if (!this.ok) return false;
      var s = this.resolve(); if (!s) return false;
      try { await s.commercialBreak(); return true; } catch (e) { return false; }
    },
    rewardedBreak: async function () {
      if (!this.ok) return false;
      var s = this.resolve(); if (!s) return false;
      try { var g = await s.rewardedBreak(); return !!g; } catch (e) { return false; }
    }
  };

  // ============ 小工具 ============
  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function fmtTime(s) {
    s = Math.max(0, s);
    var m = Math.floor(s / 60), ss = Math.floor(s % 60);
    return (m < 10 ? '0' : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
  }

  // ============ 音频引擎（WebAudio 合成，无外部资源） ============
  var Audio2 = {
    ctx: null, enabled: true, _rain: null, _rainGain: null, _music: null,
    ensure: function () {
      if (!this.ctx) {
        var C = window.AudioContext || window.webkitAudioContext;
        if (!C) { this.enabled = false; return false; }
        this.ctx = new C();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx.state === 'running';
    },
    beep: function (freq, dur, type, vol, slideTo) {
      if (!this.enabled || !this.ctx) return;
      var t = this.ctx.currentTime;
      var o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.ctx.destination); o.start(t); o.stop(t + dur + 0.02);
    },
    jump: function () { this.beep(320, 0.16, 'square', 0.10, 640); },
    dash: function () { this.beep(180, 0.28, 'sawtooth', 0.11, 520); },
    slide: function () { this.beep(260, 0.20, 'sawtooth', 0.09, 105); },
    slideChain: function () { this.beep(340, 0.16, 'sawtooth', 0.08, 150); },
    momentum: function (n) { this.beep(420 + n * 110, 0.07, 'triangle', 0.055); },
    surge: function () { this.beep(240, 0.24, 'triangle', 0.09, 520); },
    slideLeap: function () { this.beep(220, 0.22, 'triangle', 0.11, 620); },
    hurt: function () {
      this.beep(150, 0.26, 'sawtooth', 0.17, 48);
      this.beep(88, 0.18, 'square', 0.11, 40);
      this.noise(0.12, 0.15);
    },
    noise: function (dur, vol) {
      if (!this.enabled || !this.ctx) return;
      var t = this.ctx.currentTime, len = Math.ceil(this.ctx.sampleRate * dur);
      var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = this.ctx.createBufferSource(); src.buffer = buf;
      var f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1400, t);
      f.frequency.exponentialRampToValueAtTime(220, t + dur);
      var g = this.ctx.createGain(); g.gain.setValueAtTime(vol || 0.12, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.ctx.destination); src.start(t); src.stop(t + dur);
    },
    pickup: function () { this.beep(880, 0.10, 'triangle', 0.12, 1320); },
    deliver: function () { var s = this; [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { s.beep(f, 0.16, 'triangle', 0.14); }, i * 110); }); },
    tick: function () { this.beep(1200, 0.05, 'square', 0.07); },
    ui: function () { this.beep(660, 0.06, 'square', 0.08); },
    death: function () { var s = this; this.beep(420, 0.55, 'sine', 0.16, 70); [330, 247, 165].forEach(function (f, i) { setTimeout(function () { s.beep(f, 0.30, 'triangle', 0.10, f * 0.6); }, 130 + i * 130); }); },
    startRain: function () {
      if (!this.enabled || !this.ctx || this._rain) return;
      var len = 2, buf = this.ctx.createBuffer(1, this.ctx.sampleRate * len, this.ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
      var src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      var lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      var g = this.ctx.createGain(); g.gain.value = 0.05;
      src.connect(lp); lp.connect(g); g.connect(this.ctx.destination); src.start();
      this._rain = src; this._rainGain = g;
    },
    setMusic: function (cfg) {
      this.stopMusic();
      if (!this.enabled || !this.ctx || !cfg) return;
      var self = this, step = 0;
      var scale = cfg.scale, bpm = cfg.bpm, wave = cfg.wave;
      var per = 60 / bpm / 2;
      this._music = setInterval(function () {
        if (self.ctx.state !== 'running') return;
        var n = scale[step % scale.length];
        var f = 110 * Math.pow(2, n / 12);
        if (step % 2 === 0) self.beep(f, per * 0.9, wave, cfg.vol || 0.05);
        step++;
      }, per * 1000);
    },
    stopMusic: function () { if (this._music) { clearInterval(this._music); this._music = null; } }
  };

  // ============ 双语（中文 / English） ============
  var I18N = {
    zh: {
      'app.title':'霓虹快递 | Neon Courier',
      'menu.title':'霓虹快递','menu.desc':'按指定路线运送包裹，须在时限内送达终点。',
      'menu.start':'开始新游戏','menu.newOrder':'新订单','menu.continue':'继续游戏','menu.help':'操作说明',
      'menu.soundOn':'音效：开','menu.soundOff':'音效：关','menu.full':'全屏',
      'help.title':'操作说明','help.intro':'在倒计时结束前将包裹送达终点。',
      'help.k1':'左侧摇杆','help.d1':'左右拖动控制方向与速度，推至边缘为全速。','help.d2':'左右移动',
      'help.d3':'跳跃','help.d4':'滑铲（一按即发，铲行蓄势，起身顺势加速）','help.d5':'突刺（越过长缺口）','help.d6':'互动 / 对话 / 选择',
      'help.touch':'触屏：左侧摇杆移动，右侧三枚图标依次为跳跃、突刺、滑铲。',
      'common.back':'返回','common.menu':'主菜单',
      'pause.title':'暂停','pause.resume':'继续配送','pause.restart':'重送本单',
      'rotate.title':'建议横屏',
      'order.0':'天台酒吧','order.1':'废弃地铁站','order.2':'企业塔楼','order.3':'城市信号塔',
      'canvas.finish':'终点','canvas.mislead':'导航：右转 >>>','canvas.lost':'信 号 中 断',
      'tip.welcome':'控件布局','tip.welcomeText':'操作控件已按当前屏幕方向排布。',
      'tip.01':'01','tip.02':'02','tip.03':'03','tip.04':'04','tip.05':'05','tip.06':'06','tip.07':'07','tip.combo':'操作要点',
      'tip.move':'拖动摇杆控制方向与速度。','tip.jump':'前方立柱，跳跃越过。','tip.comboText':'按当前位置，可接一记连招。',
      'tip.slide':'前方低梁。一按滑铲，贴地穿过并蓄势。','tip.battery':'前方电池，顺路拾取。','tip.finish':'前方终点，护好包裹。',
      'tip.d01':'移动只由左侧摇杆控制：轻推慢行，推到边缘就是全速，松手自动回中；键盘用 A / D 或 ← / →。',
      'tip.d02':'前方立柱带红色警示，站立或滑铲经过都会撞上，按跳跃越过；离地后接一记突刺，还能跨得更远。前几道缺口铺有齐平玻璃桥，可直接跑过；后续宽缺口需跳跃。',
      'tip.d03':'跳跃与滑铲之外，另有两项连招，各计 25 分：跳起离地后接空中突刺，每次跳跃只计一次；滑铲途中起跳转为铲跃。轨迹与按键顺序见图示。',
      'tip.d04':'滑铲为一按即发的整套动作，无需按住。先以常速两倍铲冲，再贴地滑行并自动起身，身高压到一半正好过低梁。每滑行约 75 px 蓄一格动能，最多三格；起身即转为顺势加速，格数越多，加速越久。动能也可直接花出去：滑铲途中接突刺为铲刺，冲程按格数延长；接跳跃为铲跃，惯性同步加长。贴地滑行时再按一次可续铲一段，动能不清零；从任何悬空障碍下方擦过额外计 15 分并蓄一格，滑铲途中还会顺路扫到前方电池。',
      'tip.d05':'电池用于加分、补充电量，并补充少量包裹完整度；均放在无障碍通道内。',
      'tip.d06':'终点是棋盘格光柱，包裹完整度和剩余时间一起决定星级。',
      'trick.battery':'能量电池','trick.chip':'记忆碎片','trick.graze':'贴地穿越',
      'trick.slideLunge':'铲刺','trick.slideLeap':'顺势铲跃',
      'tip.dt01':'摇杆移动','tip.dt02':'跳跃越过障碍','tip.dt03':'两项连招','tip.dt04':'贴地蓄势','tip.dt05':'能量电池','tip.dt06':'终点与星级',
      'tip.dt03a':'空中突刺','tip.dt03b':'铲跃','tip.airdash':'前方缺口。跳起后接空中突刺。','tip.slidejump':'前方低梁。滑铲中铲跃，可跨缺口。','tip.d03a':'前面这道缺口比早先的宽，先按跳跃，离地后再按突刺，可在空中再前冲一段；每次跳跃只计一次，计 25 分。','tip.d03b':'低梁后面紧跟着一道缺口。滑铲从梁下过去，动作途中按跳跃即成铲跃：把铲冲的动量转成一次更远的跳，直接跨过缺口，计 25 分；起身后的短余量内补按仍计入，但不提供加速。',
      'island.keyGuide':'按键指导','island.touch':'触屏',
      'key.touchMove':'左侧摇杆','key.touchJump':'跳跃键','key.touchSlide':'滑铲键','key.touchDash':'突刺键',
      'island.detail':'下滑查看详情','island.swipeUp':'上滑收起','island.more':'详细信息','island.notifyDetail':'下滑可展开灵动岛，读完整信息。',
      'island.next':'下一步','island.toTarget':'距目标','island.timeLeft':'剩余时限','island.integrity':'完整度',
      'island.meter':' m','island.brief':'本单要点','island.upcoming':'后续动作','island.noSteps':'本段无后续动作。',
      'island.brief1':'避开障碍与缺口。','island.brief2':'拾取电池补充电量。','island.brief3':'在时限内送达终点。',
      'island.briefSub':'通用作业要点。','island.hintKeys':'按图示键位执行。','island.hintAction':'照提示完成动作。','island.swipeDownBack':'下滑返回展开态','island.stepNow':'当前','island.stage':'当前阶段','island.details':'作业详情','island.items':'项','island.scrollCue':'下滑查看更多',
      'combo.airdash':'空中突刺','combo.slidejump':'铲跃',
      'island.battery':'电池 +{v}','island.avoid':'避开障碍与缺口。','island.damage':'包裹受损 −{v}%',
      'island.chip':'记忆碎片 +{v}','island.chipText':'档案：已删除的童年记录','island.resume':'继续配送','island.resumeText':'注意剩余时限。',
      'island.scoreSuffix':' 分','island.batPrefix':'×',
      'reason.destroyed':'包裹彻底损坏','reason.timeout':'倒计时耗尽','reason.timeoutFull':'倒计时耗尽，未能按时送达。',
      'fail.title':'配送失败','fail.reason':'失败原因：','fail.time':'包裹未能送达，本单不计入总分。',
      'fail.score':'本单终止，可重新配送。','fail.retry':'重新配送','fail.back':'返回主菜单',
      'timeout.title':'时间即将耗尽','timeout.pkg':'距终点还有一段路，看一段视频能延长 10 秒。',
      'timeout.time':'倒计时已停，尚未送达。','timeout.ad':'看视频 +10 秒','timeout.loading':'加载广告…',
      'timeout.retry':'重试 / 放弃','timeout.giveup':'放弃本单','timeout.adFail':'广告没准备好，继续的话会重新配送。','timeout.boost':'时限延长 10 秒。',
      'win.perfect':'完美送达','win.delivered':'订单送达',
      'win.pkg':'包裹完整度：','win.time':'剩余时间：','win.bat':'能量电池：','win.scoreNow':'；当前分数：',
      'win.great':'客户评价：五星。','win.ok':'按时送达，客户确认签收。','win.rough':'包裹有磕碰，已完成送达。',
      'win.next':'接下一单','win.back':'返回主菜单',
      'route.title':'前方为路线分岔','route.pkg':'请在三条路线里选一条。','route.islandText':'三条路线，时限内送达',
      'route.time':'选定后本单不可更改。',
      'route.left':'剩余时间 ','route.choose':'在下方选择一条路线','route.scroll':'下滑查看其余路线','route.safe':'安全路线 · 障碍较少',
      'route.fast':'快速路线 · 距离较短','route.hidden':'隐藏路线 · 含记忆碎片',
      'route.toastFast':'已选择快速路线。','route.toastHidden':'已选择隐藏路线。','route.toastSafe':'已选择安全路线。',
      'route.safeDesc':'障碍较疏，玻璃桥完整','route.fastDesc':'距离较短，障碍较密','route.hiddenDesc':'含记忆碎片，路程较长',
      'route.sync':'路线已重连','route.syncText':'导航已切换至新路线。','canvas.sync':'R O U T E   S Y N C',
      'ending.title':'信号塔 · 处置决定','ending.intro':'三枚记忆芯片已收齐。请选择处置方式：上传至信号塔、移交企业或销毁。处置结果记入本次派送档案。',
      'ending.A':'结局 A · 唤醒城市','ending.ADesc':'上传芯片至信号塔，恢复城市记忆数据。',
      'ending.B':'结局 B · 接受报酬','ending.BDesc':'将芯片移交企业，结算报酬。',
      'ending.C':'结局 C · 销毁芯片','ending.CDesc':'销毁芯片，清除相关记录。',
      'ending.AEnd':'真结局','ending.BEnd':'现实结局','ending.CEnd':'循环结局',
      'ending.AText':'【结局 A · 唤醒城市】芯片上传完成，城市记忆数据恢复，中央系统停机。派送员代号夜鹰列入公开档案。',
      'ending.BText':'【结局 B · 接受报酬】芯片移交企业，报酬结清。派送员离开霓虹城，记忆数据缺口未处理。',
      'ending.CText':'【结局 C · 销毁芯片】芯片销毁，相关记录清除。派送任务继续，随后再次收到同一条指令：请勿开启包裹。',
      'ending.final':'最终得分：','ending.chipText':'记忆碎片：已删除的童年记录。',
      'intro.narrator':'夜鹰（旁白）','intro.client':'客户','intro.system':'调度台','intro.hacker':'零（通讯）','intro.corp':'维安（企业安保）','intro.nh':'夜鹰',
      'intro.1':'雨夜。耳机里收到一条没有发件人的订单。','intro.2':'客户附注：请勿开启包裹，导航数据不可信。',
      'intro.3':'调度单：向右前进。摇杆或 A / D 移动，空格跳跃，Shift 突刺，S 滑铲。',
      'talk.1.1':'第一单已签收。包裹内不是餐食，是编号 M-01 的记忆芯片，签收方未登记。','talk.1.2':'按调度单，我只核对地址与完整度，物品内容不在核对范围内。',
      'talk.1.3':'下一单改走废弃地铁站。导航层由企业方维护，届时以现场标识为准。',
      'talk.2.1':'地铁段导航提示与现场不符，箭头指向封闭站台。','talk.2.2':'企业方在改写导航层。以现场路况为准，不要依赖箭头。',
      'talk.3.1':'企业安保。请交出芯片，删除记忆数据属于现行城市管理规定。','talk.3.2':'调度单没有移交条款。包裹按原地址送达。',
      'talk.4.1':'信号塔已到。三枚芯片待处置：上传、移交或销毁。处置结果写入本次派送档案。'
    },
    en: {
      'app.title':'Neon Courier',
      'menu.title':'NEON COURIER','menu.desc':'Carry the package along the assigned route, and reach the finish before the deadline.',
      'menu.start':'NEW GAME','menu.newOrder':'NEW ORDER','menu.continue':'CONTINUE','menu.help':'CONTROLS',
      'menu.soundOn':'SOUND: ON','menu.soundOff':'SOUND: OFF','menu.full':'FULLSCREEN',
      'help.title':'CONTROLS','help.intro':'Deliver the package to the finish before the timer expires.',
      'help.k1':'LEFT STICK','help.d1':'Drag left / right to set direction and speed; full push is full speed','help.d2':'Move left / right',
      'help.d3':'Jump','help.d4':'Slide (one tap; build momentum, then surge on exit)','help.d5':'Lunge (clear long gaps)','help.d6':'Interact / dialogue / choose',
      'help.touch':'Touch: the left stick moves; the three icons on the right are Jump, Lunge and Slide.',
      'common.back':'BACK','common.menu':'MAIN MENU',
      'pause.title':'PAUSED','pause.resume':'RESUME','pause.restart':'RETRY ORDER',
      'rotate.title':'LANDSCAPE RECOMMENDED',
      'order.0':'Rooftop Bar','order.1':'Abandoned Metro','order.2':'Corporate Tower','order.3':'City Signal Tower',
      'canvas.finish':'FINISH','canvas.mislead':'NAV: TURN RIGHT >>>','canvas.lost':'S I G N A L   L O S T',
      'tip.welcome':'CONTROL LAYOUT','tip.welcomeText':'Controls are arranged for the current screen orientation.',
      'tip.01':'01','tip.02':'02','tip.03':'03','tip.04':'04','tip.05':'05','tip.06':'06','tip.07':'07','tip.combo':'PROCEDURE',
      'tip.move':'Drag the stick to set direction and speed.','tip.jump':'Pillar ahead. Jump over it.','tip.comboText':'A combo is available here.',
      'tip.slide':'Low beam ahead. Tap Slide to graze under and build momentum.','tip.battery':'Battery ahead. Collect it on the way.','tip.finish':'Finish ahead. Keep the package intact.',
      'tip.d01':'The left stick handles movement: a light push walks, full push sprints, and it re-centers on release; on keyboard use A / D or ← / →.',
      'tip.d02':'A red warning pillar blocks the lane, and standing or sliding into it costs integrity; press Jump to clear it, then a mid-air lunge carries you further. The first few gaps have level glass bridges and can be run across; the wider ones later need a jump.',
      'tip.d03':'Beyond jump and slide, two combos apply, 25 pts each: an air lunge after leaving the ground, once per jump, or a leap out of the slide. The diagrams show the trajectory and button order.',
      'tip.d04':'One tap runs the whole slide; holding is not required. A burst at twice running speed leads into a low glide that stands up on its own, with height halved to clear beams. Every 75 px of the glide builds one charge, up to three; standing up converts those charges into a ground surge, longer with each charge. Charges can also be spent directly: a lunge during the slide becomes a slide lunge with extra reach, and a jump becomes a slide leap with longer momentum. Tap once more during the glide to chain a second burst without losing charges; passing under any overhead obstacle adds 15 pts and one charge, and the low reach sweeps up batteries ahead.',
      'tip.d05':'Batteries add score and charge, plus a small amount of package integrity; all sit in obstacle-free lanes.',
      'tip.d06':'The finish is a checkerboard light column; package integrity and time left set the star rating.',
      'trick.battery':'ENERGY BATTERY','trick.chip':'MEMORY CHIP','trick.graze':'LOW CLEARANCE',
      'trick.slideLunge':'SLIDE LUNGE','trick.slideLeap':'CHARGED LEAP',
      'tip.dt01':'STICK MOVEMENT','tip.dt02':'JUMP OVER','tip.dt03':'TWO COMBOS','tip.dt04':'GROUND CHARGE','tip.dt05':'ENERGY BATTERIES','tip.dt06':'FINISH & STARS',
      'tip.dt03a':'AIR LUNGE','tip.dt03b':'SLIDE LEAP','tip.airdash':'Gap ahead. Lunge mid-air after the jump.','tip.slidejump':'Beam ahead. Leap out of the slide.','tip.d03a':'This gap is wider than the earlier ones: press Jump, then lunge while airborne for an extra push forward. Once per jump, 25 pts.','tip.d03b':'A gap follows the low beam. Slide underneath and press Jump during the slide to turn its momentum into a longer leap across the gap, 25 pts. A short grace after standing up still counts, but provides no speed boost.',
      'island.keyGuide':'KEY GUIDE','island.touch':'TOUCH',
      'key.touchMove':'LEFT STICK','key.touchJump':'JUMP','key.touchSlide':'SLIDE','key.touchDash':'LUNGE',
      'island.detail':'Swipe down for details.','island.swipeUp':'Swipe up to collapse.','island.more':'DETAILS','island.notifyDetail':'Swipe down to expand the island, and read the full notice.',
      'island.next':'NEXT','island.toTarget':'TO TARGET','island.timeLeft':'TIME LEFT','island.integrity':'INTEGRITY',
      'island.meter':' m','island.brief':'ORDER BRIEF','island.upcoming':'UPCOMING ACTIONS','island.noSteps':'No further actions.',
      'island.brief1':'Clear obstacles and gaps.','island.brief2':'Collect batteries for charge.','island.brief3':'Reach the finish in time.',
      'island.briefSub':'Standard procedure.','island.hintKeys':'Follow the key sequence.','island.hintAction':'Complete the action shown.','island.swipeDownBack':'Swipe down to collapse.','island.stepNow':'NOW','island.stage':'CURRENT STAGE','island.details':'MISSION DETAILS','island.items':'items','island.scrollCue':'Scroll for more.',
      'combo.airdash':'AIR LUNGE','combo.slidejump':'SLIDE LEAP',
      'island.battery':'BATTERY +{v}','island.avoid':'Dodge obstacles & gaps.','island.damage':'PACKAGE −{v}%',
      'island.chip':'MEMORY CHIP +{v}','island.chipText':'Record: a deleted childhood.','island.resume':'RESUME','island.resumeText':'Monitor the remaining time.',
      'island.scoreSuffix':' pts','island.batPrefix':'×',
      'reason.destroyed':'Package destroyed','reason.timeout':'Time ran out','reason.timeoutFull':'Time ran out before delivery',
      'fail.title':'DELIVERY FAILED','fail.reason':'Reason: ','fail.time':'Package not delivered, so no score for this order.',
      'fail.score':'Order terminated; a retry is available.','fail.retry':'RETRY DELIVERY','fail.back':'MAIN MENU',
      'timeout.title':'TIME ALMOST UP','timeout.pkg':'Still some distance to the finish; a video buys 10 more seconds.',
      'timeout.time':'Timer stopped, not delivered yet.','timeout.ad':'WATCH +10s','timeout.loading':'LOADING AD…',
      'timeout.retry':'RETRY / GIVE UP','timeout.giveup':'ABANDON ORDER','timeout.adFail':'Ad unavailable; continuing will restart the order.','timeout.boost':'Limit extended by 10 seconds.',
      'win.perfect':'PERFECT DELIVERY','win.delivered':'ORDER DELIVERED',
      'win.pkg':'Package integrity: ','win.time':'Time left: ','win.bat':'Batteries: ','win.scoreNow':'; Score: ',
      'win.great':'Customer rating: five stars.','win.ok':'Delivered on time; the customer confirmed receipt.','win.rough':'Package sustained damage; delivery completed.',
      'win.next':'NEXT ORDER','win.back':'MAIN MENU',
      'route.title':'ROUTE JUNCTION','route.pkg':'Pick one of the three routes.','route.islandText':'Three routes, deliver in time',
      'route.time':'The selection cannot be changed for this order.',
      'route.left':'Time left ','route.choose':'Select a route below','route.scroll':'Scroll for the remaining routes','route.safe':'SAFE ROUTE · FEWER HAZARDS',
      'route.fast':'FAST ROUTE · SHORTER DISTANCE','route.hidden':'HIDDEN ROUTE · MEMORY CHIP',
      'route.toastFast':'Fast route selected.','route.toastHidden':'Hidden route selected.','route.toastSafe':'Safe route selected.',
      'route.safeDesc':'Sparser hazards, intact bridges','route.fastDesc':'Shorter distance, denser hazards','route.hiddenDesc':'Memory chip included, longer detour',
      'route.sync':'ROUTE RE-LINKED','route.syncText':'Navigation switched to the new route.','canvas.sync':'R O U T E   S Y N C',
      'ending.title':'SIGNAL TOWER · DISPOSITION','ending.intro':'Three memory chips collected. Choose a disposition: upload to the tower, transfer to the corporation, or destroy. The decision is filed with this delivery.',
      'ending.A':'ENDING A · WAKE THE CITY','ending.ADesc':'Upload the chips to the tower and restore the city memory data.',
      'ending.B':'ENDING B · TAKE THE PAY','ending.BDesc':'Transfer the chips to the corporation and settle the payment.',
      'ending.C':'ENDING C · DESTROY THE CHIPS','ending.CDesc':'Destroy the chips and purge the related records.',
      'ending.AEnd':'TRUE ENDING','ending.BEnd':'PRAGMATIC ENDING','ending.CEnd':'LOOP ENDING',
      'ending.AText':'[ENDING A · WAKE THE CITY] Upload complete, city memory data restored, central systems down. Courier codename Nighthawk entered the public record.',
      'ending.BText':'[ENDING B · TAKE THE PAY] Chips transferred, payment settled. The courier leaves Neon City; the memory gap remains unresolved.',
      'ending.CText':'[ENDING C · DESTROY THE CHIPS] Chips destroyed, related records purged. Deliveries continue, and the same instruction arrives again: Do not open the package.',
      'ending.final':'FINAL SCORE: ','ending.chipText':'Memory shard: a deleted childhood record.',
      'intro.narrator':'NIGHTHAWK (NARRATION)','intro.client':'CLIENT','intro.system':'DISPATCH','intro.hacker':'ZERO (COMMS)','intro.corp':'VAYN (CORP SECURITY)','intro.nh':'NIGHTHAWK',
      'intro.1':'Rainy night. An order with no sender arrives over the earpiece.','intro.2':'Client note: Do not open the package. Navigation data is unreliable.',
      'intro.3':'Manifest: proceed right. Stick or A / D to move, Space to jump, Shift to lunge, S to slide.',
      'talk.1.1':'First order signed for. The package holds no food, but memory chip M-01; the recipient is unregistered.','talk.1.2':'Per the manifest I check the address and integrity only. Contents are outside my scope.',
      'talk.1.3':'Next order runs through the abandoned metro. The navigation layer is corporate-maintained; follow the on-site markings.',
      'talk.2.1':'Metro navigation conflicts with the site; the arrow points to a closed platform.','talk.2.2':'The corporation is rewriting the navigation layer. Trust the visible route, not the arrow.',
      'talk.3.1':'Corporate security. Hand over the chips; memory deletion is current civic policy.','talk.3.2':'The manifest has no transfer clause. The package goes to its original address.',
      'talk.4.1':'Signal tower reached. Three chips await disposition: upload, transfer, or destroy. The decision is filed with this delivery.'
    }
  };
  var LANG = 'zh';
  function T(key, vars) {
    var d = I18N[LANG] || I18N.zh;
    var v = (key in d) ? d[key] : (key in I18N.zh ? I18N.zh[key] : key);
    if (vars) for (var k in vars) v = v.split('{' + k + '}').join(vars[k]);
    return v;
  }
  function applyLang() {
    document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : 'en';
    document.title = T('app.title');
    var ns = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < ns.length; i++) {
      var v = T(ns[i].getAttribute('data-i18n'));
      if (v.indexOf('<') >= 0) ns[i].innerHTML = v; else ns[i].textContent = v;
    }
    var sw = document.querySelectorAll('.lang-switch button');
    for (var j = 0; j < sw.length; j++) sw[j].classList.toggle('on', sw[j].getAttribute('data-lang') === LANG);
    $('btn-sound').textContent = Audio2.enabled ? T('menu.soundOn') : T('menu.soundOff');
    lgMarkDirty();   // i18n 用 textContent 覆盖按钮，会抹掉插入的强光层
    var st = $('btn-start');
    if (st && State.loopC) st.textContent = T('menu.newOrder');
  }
  function setLang(l) {
    LANG = (l === 'en') ? 'en' : 'zh';
    try { localStorage.setItem('nc_lang', LANG); } catch (e) {}
    applyLang();
    // 已打开的界面里由脚本写入的文案也刷新
    if (State.scene === 'result') refreshResultText();
    if (State.scene === 'ending') refreshEndingText();
    if (dialogQueue && dialogQueue.length) showDialogOne();
    if (introQueue && introQueue.length) { introQueue.unshift(introQueue.shift()); nextIntro(); }
    if (el.order) el.order.textContent = T('order.' + clamp(State.level, 0, 3));
    islandApplyText(island.cur);
    // 展开态的按键条只在弹出时写入，切语言需就地重渲染触屏按钮名
    if (island.cur) el.isKeys.innerHTML = island.cur.kg ? keyGuideBarHTML(island.cur.kg) : '';
    if (island.cur && island.mode === 'full') { renderIslandDetail(island.cur); islandFullHead(island.cur); }
  }

  // ============ 输入 ============
  var Input = { left: false, right: false, axis: 0, jump: false, jumpReq: false, slide: false, dash: false, e: false,
    _jumpLatch: false, _dashLatch: false, _slideLatch: false };
  var KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', ArrowDown: 'slide', KeyS: 'slide',
    ShiftLeft: 'dash', ShiftRight: 'dash', KeyE: 'e'
  };
  window.addEventListener('keydown', function (e) {
    if ((e.code === 'Enter' || e.code === 'Space') && (dialogQueue || introQueue)) {
      e.preventDefault(); e.stopPropagation();
      if (dialogQueue) advanceDialog(); else nextIntro();
      return;
    }
    var k = KEYMAP[e.code]; if (!k) return;
    e.preventDefault();
    if (k === 'e') { if (!Input.e) onEPressed(); Input.e = true; return; }
    if (k === 'jump' && !Input._jumpLatch) { Input._jumpLatch = true; Input.jump = true; Input.jumpReq = true; }
    if (k === 'dash' && !e.repeat && !Input._dashLatch) { Input._dashLatch = true; Input.dash = true; }
    if (k === 'slide' && !e.repeat && !Input._slideLatch) { Input._slideLatch = true; Input.slide = true; }
    if (k !== 'dash' && k !== 'slide') Input[k] = true;
  });
  window.addEventListener('keyup', function (e) {
    var k = KEYMAP[e.code]; if (!k) return;
    if (k === 'e') { Input.e = false; return; }
    if (k === 'jump') { Input.jump = false; Input._jumpLatch = false; }
    else if (k === 'dash') { Input._dashLatch = false; }
    else if (k === 'slide') { Input._slideLatch = false; }   // 请求由下一帧 updatePlayer 消费，快速点按不丢
    else Input[k] = false;
  });
  // 触屏
  function bindTouch() {
    var btns = document.querySelectorAll('#touch .tbtn');
    btns.forEach(function (b) {
      var k = b.getAttribute('data-k');
      function down(ev) { ev.preventDefault(); Audio2.ensure();
        if (k === 'jump') { Input.jump = true; Input.jumpReq = true; Input._jumpLatch = true; }
        else if (k === 'dash') { Input.dash = true; Input._dashLatch = true; }
        else if (k === 'slide') { Input.slide = true; }
        else Input[k] = true;
        b.classList.add('on'); }
      function up(ev) { ev.preventDefault();
        if (k === 'jump') Input.jump = false;
        else if (k === 'dash') Input._dashLatch = false;
        else if (k === 'slide') { /* 请求由下一帧消费，快速点按不丢 */ }
        else Input[k] = false;
        b.classList.remove('on'); }
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointerleave', up);
      b.addEventListener('pointercancel', up);
    });
    bindJoystick();
  }
  // 可左右拉动的虚拟摇杆：输出连续轴 Input.axis（-1 ~ 1），键盘仍用布尔键
  function bindJoystick() {
    var base = $('joystick'), knob = $('joy-knob');
    if (!base || !knob) return;
    var pid = null, reach = 40;
    function setAxis(v) {
      Input.axis = v;
      knob.style.transform = 'translate(' + (v * reach).toFixed(1) + 'px, 0)';
      base.classList.toggle('active', v !== 0);
    }
    function calc(ev) {
      var r = base.getBoundingClientRect();
      reach = Math.max(16, r.width / 2 - knob.offsetWidth / 2 - 6);
      var dx = ev.clientX - (r.left + r.width / 2);
      setAxis(clamp(dx / reach, -1, 1));
    }
    base.addEventListener('pointerdown', function (ev) {
      ev.preventDefault(); Audio2.ensure(); pid = ev.pointerId;
      if (base.setPointerCapture) { try { base.setPointerCapture(pid); } catch (e) {} }
      calc(ev);
    });
    base.addEventListener('pointermove', function (ev) {
      if (pid === null || ev.pointerId !== pid) return;
      ev.preventDefault(); calc(ev);
    });
    function end(ev) {
      if (pid !== null && ev.pointerId !== pid) return;
      pid = null; setAxis(0);
    }
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
    base.addEventListener('lostpointercapture', end);
    window.addEventListener('blur', function () { pid = null; setAxis(0); });
  }

  // ============ DOM ============
  var el = { isKeys: document.getElementById('island-keys'),
    canvas: $('canvas'), hud: $('hud'), timer: $('timer'), pkgFill: $('pkg-fill'), pkgPct: $('pkg-pct'),
    order: $('order'), score: $('score'), battery: $('battery'), dialog: $('dialogue'),
    dialogWho: $('island-title'), dialogTxt: $('island-text'),
    menu: $('menu'), help: $('help'), pause: $('pause'), result: $('result'), ending: $('ending'),
    resTitle: $('res-title'), resStars: $('res-stars'), resPkg: $('res-pkg'), resTime: $('res-time'),
    resBat: $('res-bat'), resScore: $('res-score'), resBtns: $('res-btns'), endingCard: $('ending-card'),
    toast: $('toast'), touch: $('touch'), storyTap: $('story-tap'),
    routeSync: $('route-sync'),
    island: $('island'), isIco: $('island-ico'), isTitle: $('island-title'), isNum: $('island-num'),
    isDetail: $('island-detail'), isBackdrop: $('island-backdrop'),
    isGesture: $('island-gesture'), trickFeed: $('trick-feed'),
    isText: $('island-text'), isTag: $('island-tag'), isCombo: $('island-combo'),
    isFullHint: $('island-full-hint')
  };
  el.isDetail.addEventListener('scroll', syncDetailHint, { passive: true });
  var ctx = el.canvas.getContext('2d');
  var VIEW = { w: 960, h: 540, dpr: 1 };

  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var portrait = h > w;
    var root = $('game-root');
    if (root) root.classList.toggle('portrait', portrait);
    State.cam.baseZoom = portrait ? 1.06 : 1;   // 竖屏稍微推近，减少画面空旷感
    // 竖屏时画面收进中段舞台，上下留给 HUD 与拇指操作区
    var r = el.canvas.getBoundingClientRect();
    var vw = Math.max(1, Math.round(r.width)), vh = Math.max(1, Math.round(r.height));
    // 全平台填充率上限：超大屏适度收敛画布像素，避免高 DPR 下逐帧光栅化拖慢
    var maxPixels = 1600000;
    var eff = Math.max(1, Math.min(dpr, Math.sqrt(maxPixels / Math.max(1, vw * vh))));
    VIEW.w = vw; VIEW.h = vh; VIEW.dpr = eff;
    el.canvas.width = Math.floor(vw * eff); el.canvas.height = Math.floor(vh * eff);
    ctx.setTransform(eff, 0, 0, eff, 0, 0);
    if (lensLayer) lensLayer.width = 0;      // 尺寸变化强制重算折射缓存
    if (motionBuf) motionBuf.width = 0;
    skyGradKey = ''; skyBufKey = ''; edgeKey = '';
    platCache = Object.create(null); reflCache = Object.create(null);
    resetHudCache(); updatePkg();
    if (State.player) {
      State.cam.x = State.player.x + State.player.w / 2 - (vw / State.cam.zoom) / 2;
      State.cam.y = State.player.y + State.player.h / 2 - (vh / State.cam.zoom) / 2;
    }
    buildRain();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 60); });

  function isTouch() {
    return ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  }

  // ============ 游戏状态 ============
  var State = {
    scene: 'menu',        // menu / play / dialogue / pause / result / ending
    level: 0,             // 当前关卡索引
    score: 0, batteries: 0, pkg: 100,
    timeLeft: 0, extended: false, fixedOnce: false,
    cam: { x: 0, y: 0, zoom: 1 },
    shake: 0, finishX: 0, worldW: 0,
    platforms: [], obstacles: [], pickups: [], events: [], particles: [],
    player: null, death: null, rain: [], t: 0, routeChosen: {}, theme: null,
    speedK: 0, loopId: 0, lastTs: 0,
    hitStop: 0, hurtFlash: 0, hitDir: -1
  };

  // ============ 主题（美术配色，赛博霓虹） ============
  var THEMES = {
    roof:   { sky0:'#101F3A', sky1:'#173A6B', neon:'#FFC107', neon2:'#64B5F6', ground:'#0C182E', rain:true,  music:{scale:[0,3,5,7,10,7,5,3], bpm:120, wave:'triangle', vol:0.05} },
    metro:  { sky0:'#070E1A', sky1:'#0A1B33', neon:'#64B5F6', neon2:'#1976D2', ground:'#0A1626', rain:false, music:{scale:[0,3,6,7,10,12,10,7], bpm:140, wave:'square',   vol:0.05} },
    tower:  { sky0:'#0A1E36', sky1:'#123B5E', neon:'#64B5F6', neon2:'#E3F2FD', ground:'#0E2236', rain:false, music:{scale:[0,2,5,7,9,7,5,2], bpm:132, wave:'sawtooth', vol:0.04} },
    tower_top:{sky0:'#070E1A', sky1:'#101F3A', neon:'#FFC107', neon2:'#FFD54F', ground:'#0B1830', rain:true,  music:{scale:[0,5,7,12,7,5,3,0], bpm:160, wave:'sawtooth', vol:0.06} }
  };

  // ============ 剧情脚本 ============
  var INTRO = [
    { who: 'intro.narrator', text: 'intro.1' },
    { who: 'intro.client', text: 'intro.2' },
    { who: 'intro.system', text: 'intro.3' }
  ];
  var END_TALK = [
    [ { who: 'intro.hacker', text: 'talk.1.1' }, { who: 'intro.nh', text: 'talk.1.2' }, { who: 'intro.hacker', text: 'talk.1.3' } ],
    [ { who: 'intro.nh', text: 'talk.2.1' }, { who: 'intro.hacker', text: 'talk.2.2' } ],
    [ { who: 'intro.corp', text: 'talk.3.1' }, { who: 'intro.nh', text: 'talk.3.2' } ],
    [ { who: 'intro.hacker', text: 'talk.4.1' } ]
  ];

  // ============ 关卡构建 ============
  function makePlayer(x, y) {
    return { x: x, y: y, w: 44, h: 38, vx: 0, vy: 0, onGround: false,
      sliding: false, slideT: 0, slideLungeT: 0, slideDir: 1, slideChain: 0,
      momentum: 0, momDist: 0, surge: 0, surgeK: 1, dashDur: 0,
      dashing: false, dashT: 0, dashDir: 1, dashCd: 0, face: 1, coyote: 0,
      jumpBuf: 0, jumpHoldT: 0, holdBlend: 0, dashBuf: 0, landT: 0,
      spawnX: x, spawnY: y, bob: 0, invuln: 0, hurtT: 0,
      jumpGlide: 0, jumpGlideK: 0, slideInitiated: false };
  }

  // 难度曲线：第一关纯上手，之后逐级加缺口宽度、障碍种类与密度
  var DIFF = [
    { time: 120, gap: [70, 100],  seg: [440, 620], trap: 0.30, bat: 2.2, fall: 12, hurt: 0.70,
      kinds: [], pitch: false, rescue: 0 },
    { time: 110, gap: [100, 140], seg: [360, 520], trap: 0.55, bat: 2.0, fall: 16, hurt: 0.85,
      kinds: ['beam', 'billboard'], pitch: false, rescue: 72 },
    { time: 105, gap: [130, 175], seg: [300, 460], trap: 0.95, bat: 1.8, fall: 22, hurt: 1.00,
      kinds: ['beam', 'billboard', 'drone', 'laser'], pitch: true, rescue: 64 },
    { time: 100, gap: [150, 205], seg: [270, 420], trap: 1.55, bat: 1.6, fall: 28, hurt: 1.15,
      kinds: ['beam', 'billboard', 'drone', 'laser', 'drone', 'laser'], pitch: true, rescue: 58 }
  ];

  // 障碍的危险横向范围：含无人机巡逻区间与激光/横梁的接近缓冲
  function obstacleDangerX(o) {
    if (o.type === 'drone') return [o.cx - o.range - 45, o.cx + o.range + o.w + 45];
    if (o.type === 'laser') return [o.x - 45, o.x + o.w + 45];
    if (o.type === 'beam') return [o.x - 48, o.x + o.w + 48];
    if (o.type === 'billboard') return [o.x - 55, o.x + o.w + 55];
    return [o.x - 40, o.x + o.w + 40];
  }

  // 一条基础连续地形 + 障碍/拾取/事件；保证一定能通过（缺口宽度可跳）
  function buildLevel(idx, route) {
    var theme, worldW, orderName, finishX;
    var rnd = mulberry32(1000 + idx * 97);
    var GROUND = 420; // 基准地面 y（屏幕坐标，玩家在此高度站立，相机跟随）
    var P = [], O = [], PU = [], EV = [];
    var isFast = route === 'fast', isHidden = route === 'hidden';
    var D = DIFF[clamp(idx, 0, DIFF.length - 1)];
    var trap = D.trap * (isFast ? 1.55 : (isHidden ? 0.75 : 1));   // 障碍密度
    var bat  = D.bat  * (isFast ? 1.35 : (isHidden ? 1.7 : 1));    // 电池密度

    if (idx === 0) { theme = 'roof'; worldW = 5500; }
    else if (idx === 1) { theme = 'metro'; worldW = 10000; }
    else if (idx === 2) { theme = 'tower'; worldW = 10200; }
    else { theme = 'tower_top'; worldW = 10400; }
    orderName = T('order.' + clamp(idx, 0, 3));
    var timeLimit = D.time;
    finishX = worldW - 260;

    // 地形分段：ground -> gap -> ground ...；gaps 记录每个缺口的真实边界
    P.push({ x: -600, y: GROUND, w: 1300, h: 200, type: 'ground' });  // 左侧延伸：锁中心时仍有地面
    var x = 700, gaps = [], segGuard = 0, batteryXs = [], extraDanger = [];
    var scriptMarks = [];
    if (idx === 0) {
      // 第一关脚本化：教程说"前方有某种地势"，那段地势就真的摆在前方，可立刻上手练
      var SEG = [[-600, 700], [790, 1380], [1465, 2010], [2100, 2590],
                 [2670, 3280], [3370, 3760], [4090, 4680], [4880, 5025]];
      for (var si = 1; si < SEG.length; si++) {
        P.push({ x: SEG[si][0], y: GROUND, w: SEG[si][1] - SEG[si][0], h: 200, type: 'ground' });
        // 第 6 道是"跳起后空中突刺"的宽缺口；第 7 道是"滑铲后立刻起跳"的缺口
        gaps.push({ l: SEG[si - 1][1], r: SEG[si][0], y: GROUND,
          practice: si === 6 ? 'airdash' : si === 7 ? 'slidejump' : '' });
      }
      // 教学障碍：立柱（跳）、低梁（滑铲）、低梁后紧跟缺口（滑铲接跳）
      O.push({ type: 'billboard', x: 1150, y: GROUND - 70, w: 26, h: 70, hurt: 10, tut: 'jump' });
      O.push({ type: 'beam', x: 2750, y: GROUND - 48, w: 90, h: 22, hurt: 8, tut: 'slide' });
      O.push({ type: 'beam', x: 4510, y: GROUND - 48, w: 90, h: 22, hurt: 8, tut: 'slide2' });
      var BAT = [917, 1233, 1588, 1763, 2295, 2499, 3045, 3541, 4235, 4890, 5056];
      for (var bi0 = 0; bi0 < BAT.length; bi0++)
        PU.push({ type: 'battery', x: BAT[bi0], y: GROUND - 46, taken: false, val: 10 });
      x = SEG[SEG.length - 1][1];
      // 提前量 360~700px，保证地势/障碍进入视野前教程已弹出
      scriptMarks = [
        { key: 'jump', at: 450, target: 1150 },
        { key: 'battery', at: 1228, target: 1588 },
        { key: 'slide', at: 2050, target: 2750 },
        { key: 'airdash', at: 3280, target: 4090 },
        { key: 'slidejump', at: 4180, target: 4880 },
        { key: 'finish', at: finishX - 500, target: finishX }
      ];
    } else {
      while (x < finishX - 400 && segGuard < 40) {
        segGuard++;
        var gapW = D.gap[0] + rnd() * (D.gap[1] - D.gap[0]);
        if (isFast) gapW *= 1.15;
        var gapL = x, gapR = x + gapW;
        gaps.push({ l: gapL, r: gapR, y: GROUND });
        var segW = D.seg[0] + rnd() * (D.seg[1] - D.seg[0]);
        // 高低差只在第三关起出现，第一二关保持全平，便于上手
        var py = GROUND + (D.pitch ? (isHidden && rnd() < 0.5 ? -60 : (rnd() < 0.35 ? -60 : 0)) : 0);
        P.push({ x: gapR, y: py, w: segW, h: 200, type: 'ground' });
        // 先布障碍，再布电池：电池必须避开所有障碍的危险区，且彼此拉开间距
        var platTop = py, safe = Math.min(90, segW * 0.12);
        // 为每个平台预留一条无障碍"电池通道"，宽度随平台长度自适应
        var laneW = Math.min(140, segW * 0.20);
        var laneStart = gapR + safe + rnd() * Math.max(1, segW - safe * 2 - laneW);
        var lane = [laneStart, laneStart + laneW];
        // 电池通道必须避开教学障碍，避免"想吃电池就得撞障碍"
        for (var la = 0; la < 16; la++) {
          var hit = false;
          for (var dj = 0; dj < extraDanger.length; dj++)
            if (lane[1] > extraDanger[dj][0] && lane[0] < extraDanger[dj][1]) { hit = true; break; }
          if (!hit) break;
          laneStart = gapR + safe + rnd() * Math.max(1, segW - safe * 2 - laneW);
          lane = [laneStart, laneStart + laneW];
        }
        var danger = extraDanger.slice();
        // 障碍只在电池通道之外的左右两段生成，既能保证难度，也不会逼玩家贴障碍捡电池
        var leftLo = gapR + safe, leftHi = lane[0] - 10;
        var rightLo = lane[1] + 10, rightHi = gapR + segW - safe;
        var placeObs = function (kind) {
          var hm = D.hurt, made = null, dz = null;
          for (var att = 0; att < 6; att++) {
            var useLeft = (rightHi - rightLo < 60) || (leftHi - leftLo > 60 && rnd() < 0.5);
            var lo = useLeft ? leftLo : rightLo, hi = useLeft ? leftHi : rightHi;
            var kw = kind === 'beam' ? 90 : kind === 'drone' ? 46 : kind === 'billboard' ? 26 : kind === 'laser' ? 16 : 40;
            if (hi - lo < kw + 6) break;
            var ox = lo + rnd() * Math.max(1, hi - lo - kw);
            if (kind === 'beam') made = { type: 'beam', x: ox, y: platTop - 48, w: 90, h: 22, hurt: Math.round(12 * hm) };
            else if (kind === 'billboard') made = { type: 'billboard', x: ox, y: platTop - 70, w: 26, h: 70, hurt: Math.round(14 * hm) };
            else if (kind === 'laser') made = { type: 'laser', x: ox, y: platTop - 130, w: 16, h: 130, hurt: Math.round(18 * hm), on: false, phase: rnd() * 2, onT: 0.9, offT: 1.1 };
            else if (kind === 'drone') made = { type: 'drone', x: ox, y: platTop - 70 - rnd() * 40, w: 46, h: 26,
              hurt: Math.round(16 * hm), dir: 1, cx: ox, range: 70 + rnd() * 90, spd: 60 + rnd() * 60 };
            if (!made) break;
            if (made.x < lo || made.x + made.w > hi) { made = null; continue; }
            dz = obstacleDangerX(made);
            if (dz[1] < lane[0] - 10 || dz[0] > lane[1] + 10) break;
            made = null;
          }
          if (made) { O.push(made); danger.push(dz); return true; }
          return false;
        };
        // 关卡拉长后按距离控制障碍密度：保底隔段出现，避免累计伤害压垮整局
        if (idx >= 1 && D.kinds.length && (idx >= 3 || segGuard % 2 === 1)) placeObs(rnd() < 0.5 ? 'billboard' : 'laser');
        var count = Math.max(0, Math.floor((segW / 220) * trap * 0.6)) + (idx >= 3 ? 1 : 0);
        for (var cc = 0; cc < count; cc++) {
          if (D.kinds.length) placeObs(D.kinds[Math.floor(rnd() * D.kinds.length)]);
        }
        // 电池：通道内放一颗；长平台按密度再尝试补一颗，彼此至少 170px
        var placed = [];
        var mainX = lane[0] + Math.max(0, (laneW - 24) / 2);
        var mainOk = true;
        for (var dm = 0; dm < danger.length; dm++)
          if (mainX + 24 > danger[dm][0] && mainX < danger[dm][1]) { mainOk = false; break; }
        if (mainOk) {
          PU.push({ type: 'battery', x: mainX, y: platTop - 46, taken: false, val: 10 });
          placed.push(mainX); batteryXs.push(mainX);
        }
        if (rnd() < 0.55 * bat) {
          for (var tryN = 0; tryN < 22; tryN++) {
            var bx = gapR + safe + 20 + rnd() * Math.max(1, segW - safe * 2 - 40);
            var ok = true;
            for (var di = 0; di < danger.length; di++)
              if (bx + 24 > danger[di][0] && bx < danger[di][1]) { ok = false; break; }
            if (ok) for (var pj = 0; pj < placed.length; pj++)
              if (Math.abs(bx - placed[pj]) < 170) { ok = false; break; }
            if (!ok) continue;
            PU.push({ type: 'battery', x: bx, y: platTop - 46, taken: false, val: 10 });
            placed.push(bx); batteryXs.push(bx);
            break;
          }
        }
        x = gapR + segW;
      }
    }
    // 终点平台 + 终点门
    P.push({ x: Math.min(finishX - 40, x), y: GROUND, w: 760, h: 200, type: 'ground' }); // 与最后一段无缝衔接 + 右侧延伸

    // 缺口下方的窄玻璃栈道：失足只下沉 60~70px，跳一下就能回到地面，不会一路坠到死
    for (var gi = 0; gi < gaps.length; gi++) {
      var g = gaps[gi];
      if (g.practice) continue;   // 教学实践缺口是真缺口，得跳/突刺过去
      P.push({ x: g.l - 14, y: GROUND + D.rescue, w: (g.r - g.l) + 28, h: 160, type: 'rescue' });
    }

    // 移动平台帮助跨过大缺口（第2关起）
    if (idx >= 1) {
      for (var mi = 0; mi < gaps.length; mi++) {
        var gg = gaps[mi];
        if (gg.r - gg.l > 150) {
          var mid = (gg.l + gg.r) / 2;
          O.push({ type: 'mover', x: mid - 55, y: GROUND - 20, w: 110, h: 18, moveAxis: 'x',
            range: 60, spd: 55, phase: rnd() * 6, solid: true, plat: true });
        }
      }
    }

    // 隐藏路线额外剧情碎片（第2关起且选隐藏）
    if (isHidden) {
      var chipX = finishX * 0.6, chipOk = false;
      for (var ct = 0; ct < 20 && !chipOk; ct++) {
        chipOk = true;
        for (var co = 0; co < O.length; co++) {
          if (O[co].plat) continue;
          var dz = obstacleDangerX(O[co]);
          if (chipX + 24 > dz[0] && chipX < dz[1]) { chipOk = false; break; }
        }
        if (!chipOk) chipX += 90;
      }
      PU.push({ type: 'chip', x: chipX, y: GROUND - 90, taken: false, val: 60, text: T('ending.chipText') });
    }

    // 路线选择事件（第2关起，在中段触发一次分叉）
    if (idx >= 1 && !route) {
      EV.push({ type: 'route', x: Math.floor(worldW * 0.45), done: false });
    }

    var marks = idx === 0 ? scriptMarks : [];
    return { marks: marks, theme: theme, worldW: worldW, finishX: finishX, timeLimit: timeLimit, orderName: orderName,
      finishX: finishX, platforms: P, obstacles: O, pickups: PU, events: EV, GROUND: GROUND,
      gaps: gaps, fallDmg: D.fall, rescueY: GROUND + D.rescue };
  }

  // ============ 粒子 ============
  // 收敛：每次只出少量偏大的光粒，方向沿水平扇形收束，不再满屏碎点
  function spark(x, y, color, n) {
    var cnt = Math.min(6, n || 4);
    for (var i = 0; i < cnt; i++) {
      var u = cnt === 1 ? 0 : (i / (cnt - 1)) * 2 - 1;
      State.particles.push({ x: x, y: y,
        vx: u * 165 + (Math.random() * 2 - 1) * 35,
        vy: -45 - Math.random() * 95 - Math.abs(u) * 20,
        life: 0.42 + Math.random() * 0.16, life0: 0.58, sq: 5 + Math.random() * 3, color: color });
    }
  }
  function smoke(x, y) {
    State.particles.push({ x: x, y: y, vx: (Math.random() * 2 - 1) * 20, vy: -40 - Math.random() * 30, life: 0.9, color: '#90A4AE' });
  }
  // 受击爆散：朝受力方向喷射的碎光 + 两道冲击环
  function impactBurst(x, y, dir) {
    State.particles.push({ x: x, y: y, vx: 0, vy: 0, life: 0.30, life0: 0.30,
      color: '#FFC107', ring: true, maxR: 48 });
    State.particles.push({ x: x, y: y, vx: 0, vy: 0, life: 0.42, life0: 0.42,
      color: '#E3F2FD', ring: true, maxR: 78 });
    for (var i = 0; i < 9; i++) {
      var sp = 170 + Math.random() * 210;
      State.particles.push({ x: x, y: y,
        vx: dir * sp * (0.7 + Math.random() * 0.5), vy: (Math.random() - 0.62) * 250,
        life: 0.34 + Math.random() * 0.28, life0: 0.62, sq: 6 + Math.random() * 4,
        color: i % 4 === 0 ? '#ffffff' : (i % 3 === 0 ? '#FF8F00' : '#FFC107') });
    }
  }
  // 液态玻璃碎片（死亡演出）
  function shatter(x, y, color) {
    for (var i = 0; i < 14; i++) {
      var a = Math.random() * Math.PI * 2, sp = 70 + Math.random() * 280;
      State.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 100,
        life: 0.9 + Math.random() * 0.8, color: i % 4 === 0 ? '#ffffff' : (i % 3 === 0 ? '#64B5F6' : color),
        shard: true, size: 8 + Math.random() * 14, rot: Math.random() * 6, vr: (Math.random() * 2 - 1) * 7 });
    }
  }

  // ============ 界面图标：规整实心符号（16×16） ============
  var PIX = {
    jump:   [[7,2,2,2],[5,4,6,2],[3,6,10,2],[7,8,2,5],[2,13,12,2]],
    dash:   [[1,5,4,2],[1,9,4,2],[6,4,2,8],[8,5,2,6],[10,6,2,4],[12,7,2,2]],
    slide:  [[2,8,9,3],[11,5,4,3],[1,12,14,2],[12,3,3,2]],
    move:   [[0,7,2,2],[2,5,2,2],[2,9,2,2],[4,7,8,2],[12,5,2,2],[12,9,2,2],[14,7,2,2]],
    left:   [[0,7,2,2],[2,5,2,2],[2,9,2,2],[4,7,12,2]],
    right:  [[12,5,2,2],[12,9,2,2],[14,7,2,2],[0,7,12,2]],
    pause:  [[4,3,3,10],[9,3,3,10]],
    timer:  [[6,1,4,2],[4,3,8,2],[3,5,2,6],[11,5,2,6],[4,11,8,2],[6,13,4,2],[7,5,2,4],[9,8,2,2]],
    pkg:    [[2,4,12,2],[2,6,2,8],[12,6,2,8],[7,6,2,8],[2,14,12,2]],
    order:  [[4,2,8,2],[3,4,2,9],[11,4,2,9],[4,13,8,2],[6,6,4,2],[6,9,4,2]],
    score:  [[5,2,6,2],[5,4,6,4],[3,4,2,3],[11,4,2,3],[7,8,2,4],[5,12,6,2]],
    battery:[[3,4,10,2],[3,12,10,2],[3,6,2,6],[11,6,2,6],[13,7,2,2],[6,7,2,3],[9,7,2,3]],
    tip:    [[6,2,4,2],[5,4,6,3],[4,7,8,2],[5,9,6,2],[6,11,4,2],[6,13,4,1]],
    combo:  [[2,3,4,2],[4,5,4,2],[6,7,4,2],[8,9,4,2],[10,11,4,2]],
    welcome:[[4,1,8,2],[3,3,2,10],[11,3,2,10],[4,13,8,2],[6,11,4,2]],
    go:     [[2,7,10,2],[8,3,2,2],[10,5,2,2],[12,7,2,2],[10,9,2,2],[8,11,2,2]],
    warn:   [[6,2,4,2],[5,4,6,2],[4,6,8,2],[3,8,10,2],[2,10,12,2],[7,5,2,3],[7,9,2,1]],
    next:   [[2,7,8,2],[8,4,2,2],[10,5,2,2],[12,7,2,2],[10,9,2,2],[8,10,2,2]],
    rotate: [[4,1,8,2],[3,3,2,10],[11,3,2,10],[4,13,8,2],[6,11,4,2],[14,3,2,2]],
    chip:   [[5,4,6,8],[6,3,1,2],[9,3,1,2],[6,12,1,2],[9,12,1,2],[2,5,2,1],[12,5,2,1],[2,9,2,1],[12,9,2,1]]
  };
  var pixUid = 0;
  function pixSVG(name, pretty) {
    var d = PIX[name] || PIX.tip;
    var gid = 'pg' + (++pixUid);
    var out = '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
    if (pretty) out += '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#ffffff" stop-opacity=".55"/>'
      + '<stop offset=".42" stop-color="currentColor"/>'
      + '<stop offset="1" stop-color="currentColor"/>'
      + '</linearGradient></defs>';
    var fill = pretty ? 'url(#' + gid + ')' : 'currentColor';
    for (var i = 0; i < d.length; i++)
      out += '<rect x="' + d[i][0] + '" y="' + d[i][1] + '" width="' + d[i][2] + '" height="' + d[i][3] + '" fill="' + fill + '"/>';
    return out + '</svg>';
  }

  // 灵动岛专用横向图标（24×16 线性符号）：贴合圆角长方形条，不留白、不压扁
  var ISO = {
    move:    '<path d="M4 8h16"/><path d="M6.5 4.5L3 8l3.5 3.5"/><path d="M17.5 4.5L21 8l-3.5 3.5"/><circle cx="12" cy="8" r="1.8" fill="currentColor" stroke="none"/>',
    jump:    '<path d="M12 13V3"/><path d="M7.5 7L12 2.5l4.5 4.5"/><path d="M4 14.5h16"/>',
    dash:    '<path d="M2 5.5h5M2 10.5h5"/><path d="M9 3.5L20 8 9 12.5z" fill="currentColor" stroke="none"/>',
    slide:   '<circle cx="18" cy="4" r="2"/><path d="M3 10h9l4-3"/><path d="M2 13.5h20"/>',
    battery: '<rect x="2.5" y="4" width="16" height="8" rx="1.5"/><rect x="20" y="6.5" width="2" height="3" rx=".5" fill="currentColor" stroke="none"/><path d="M10 5.5L7 8.5h3l-1 3 4-4h-3z" fill="currentColor" stroke="none"/>',
    tip:     '<path d="M12 2a4.6 4.6 0 0 0-2.7 8.3v1.2h5.4v-1.2A4.6 4.6 0 0 0 12 2z"/><path d="M9.8 13.2h4.4"/>',
    combo:   '<path d="M2 11h4l3-6 3.5 8 2.5-4H21"/><circle cx="9" cy="5" r="1.4" fill="currentColor" stroke="none"/>',
    warn:    '<path d="M12 1.9L19 14.1H5z"/><path d="M12 5.9v4"/><circle cx="12" cy="12.1" r=".95" fill="currentColor" stroke="none"/>',
    go:      '<path d="M2 8h14"/><path d="M11 3.5l6 4.5-6 4.5"/>',
    next:    '<path d="M2 8h14"/><path d="M11 3.5l6 4.5-6 4.5"/>',
    order:   '<rect x="5" y="2" width="14" height="12" rx="1.6"/><path d="M8.5 6h7M8.5 9.5h7"/>',
    pkg:     '<rect x="3" y="3.5" width="18" height="9" rx="1.4"/><path d="M12 3.5v9M3 8h18"/>',
    chip:    '<rect x="7" y="3" width="10" height="10" rx="1.4"/><path d="M10 1v2M14 1v2M10 13v2M14 13v2M4 6h3M4 10h3M17 6h3M17 10h3"/><rect x="10" y="6" width="4" height="4" rx=".6"/>',
    score:   '<path d="M12 2l2.4 5 5.5.7-4 3.9 1 5.4-4.9-2.7L7.1 17l1-5.4-4-3.9 5.5-.7z" fill="currentColor" stroke="none"/>',
    timer:   '<circle cx="12" cy="8" r="5.6"/><path d="M12 4.6V8l2.4 1.5"/>',
    pause:   '<rect x="7" y="3" width="3.4" height="10" rx="1"/><rect x="13.6" y="3" width="3.4" height="10" rx="1"/>',
    left:    '<path d="M20 8H4"/><path d="M8.5 4L4 8l4.5 4"/>',
    right:   '<path d="M4 8h16"/><path d="M15.5 4L20 8l-4.5 4"/>',
    welcome: '<rect x="8" y="1" width="8" height="14" rx="2"/><path d="M11 12.6h2"/><path d="M3 11a7 7 0 0 0 12 1.5"/>',
    rotate:  '<rect x="8" y="1" width="8" height="14" rx="2"/><path d="M11 12.6h2"/><path d="M3 11a7 7 0 0 0 12 1.5"/>'
  };
  function islandIconSVG(name) {
    return '<svg viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" '
      + 'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + (ISO[name] || ISO.tip) + '</svg>';
  }

  // 电池拾取：扩散光环 + 放射火花 + 上浮 +10 + HUD 弹跳 + 屏幕绿闪
  function pickupBurst(x, y, val) {
    var cx = x + 12, cy = y + 10;
    State.particles.push({ x: cx, y: cy, vx: 0, vy: 0, life: 0.48, life0: 0.48,
      color: '#64B5F6', ring: true, maxR: 72 });
    State.particles.push({ x: cx, y: cy, vx: 0, vy: 0, life: 0.62, life0: 0.62,
      color: '#E3F2FD', ring: true, maxR: 98 });
    for (var i = 0; i < 10; i++) {
      var a = (i / 10) * Math.PI * 2, sp = 150 + Math.random() * 170;
      State.particles.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0.5 + Math.random() * 0.35, life0: 0.85, sq: 6 + Math.random() * 4,
        color: i % 3 === 0 ? '#ffffff' : '#64B5F6' });
    }
    State.particles.push({ x: cx - 14, y: cy - 16, vx: 0, vy: -95, life: 0.85, life0: 0.85,
      color: '#64B5F6', float: true, text: '+' + val, size: 22 });
    State.pickFlash = 1;
    var sx = (cx - State.cam.x) * State.cam.zoom, sy = (cy - State.cam.y) * State.cam.zoom;
    State.pickFlashX = sx; State.pickFlashY = sy;
    var pill = el.battery.parentNode;
    if (pill) { pill.classList.remove('pop'); void pill.offsetWidth; pill.classList.add('pop'); }
    Audio2.pickup(); Audio2.beep(1320, 0.09, 'triangle', 0.10, 1760);
  }

  // ============ 灵动岛：新手教程 + 实时通知 ============
  var island = { cur: null, phase: 'expanded', t: 0, dur: 0, queue: [], seen: {}, visible: false,
    mode: 'expanded', manual: false, tutorialQueue: [] };
  var ISLAND_EXPAND = 3.0;     // 任何信息展开 3 秒后自动收回
  var ISLAND_IDLE = 0.9;       // 收回成「图标 + 数字」小胶囊后停留，再完全收起
  // 新手教程的按键指导：键盘等价键帽 + 触屏按钮名，按动作步骤排列
  var KEY_GUIDE = {
    move:      { steps: [['A / D', '← / →']], touch: ['key.touchMove'] },
    jump:      { steps: [['W', '↑', 'Space']], touch: ['key.touchJump'] },
    slide:     { steps: [['S', '↓']], touch: ['key.touchSlide'] },
    airdash:   { steps: [['W', '↑', 'Space'], ['Shift']], touch: ['key.touchJump', 'key.touchDash'] },
    slidejump: { steps: [['S', '↓'], ['W', '↑', 'Space']], touch: ['key.touchSlide', 'key.touchJump'] },
    battery:   { steps: [['A / D', '← / →']], touch: ['key.touchMove'] },
    finish:    { steps: [['A / D', '← / →']], touch: ['key.touchMove'] }
  };
  function keyCapsHTML(kg, compact) {
    var g = KEY_GUIDE[kg]; if (!g) return '';
    var out = '';
    for (var i = 0; i < g.steps.length; i++) {
      if (i) out += '<span class="kseq-arr">›</span>';
      out += '<span class="kseq-group">';
      var st = g.steps[i];
      for (var k = 0; k < st.length; k++)
        out += '<kbd class="kbd' + (compact ? ' sm' : '') + '">' + st[k] + '</kbd>';
      out += '</span>';
    }
    return out;
  }
  function keyTouchHTML(kg) {
    var g = KEY_GUIDE[kg]; if (!g) return '';
    var out = '';
    for (var i = 0; i < g.touch.length; i++) {
      if (i) out += '<span class="kseq-arr">›</span>';
      out += '<span class="ktouch-btn">' + T(g.touch[i]) + '</span>';
    }
    return '<span class="ktouch-label">' + T('island.touch') + '</span>' + out;
  }
  function keyGuideBarHTML(kg) {
    return '<span class="ik-caps">' + keyCapsHTML(kg, true) + '</span>'
      + '<span class="ik-touch">' + keyTouchHTML(kg) + '</span>';
  }
  function keyGuideCardHTML(kg) {
    if (!kg || !KEY_GUIDE[kg]) return '';
    return '<div class="dt-keys dt-in">'
      + '<div class="dt-keys-title">' + T('island.keyGuide') + '</div>'
      + '<div class="dt-keys-row">' + keyCapsHTML(kg, false) + '</div>'
      + '<div class="dt-keys-touch">' + keyTouchHTML(kg) + '</div></div>';
  }
  function comboSVG(type) {
    if (type === 'airdash') {
      return '<svg class="combo-svg" viewBox="0 0 62 38">'
        + '<path d="M4 30 Q18 4 32 20" stroke="#64B5F6" stroke-width="2" fill="none" stroke-linecap="round"/>'
        + '<path d="M32 20 L56 12" stroke="#FFC107" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round"/>'
        + '<path d="M51 8 L58 12 L52 16" stroke="#FFC107" stroke-width="1.8" fill="none" stroke-linecap="round"/>'
        + '<circle cx="4" cy="30" r="2.5" fill="#fff"/><circle cx="32" cy="20" r="2.8" fill="#64B5F6"/>'
        + '</svg>';
    }
    return '<svg class="combo-svg" viewBox="0 0 62 38">'
      + '<path d="M4 31 L25 31" stroke="#FFC107" stroke-width="3" fill="none" stroke-linecap="round"/>'
      + '<path d="M7 34 L22 34" stroke="#FFC107" stroke-width="1.4" opacity=".55" fill="none" stroke-linecap="round"/>'
      + '<path d="M25 31 Q40 1 60 12" stroke="#64B5F6" stroke-width="2.2" fill="none" stroke-linecap="round"/>'
      + '<path d="M55 8 L60 12 L54 17" stroke="#64B5F6" stroke-width="1.8" fill="none" stroke-linecap="round"/>'
      + '<circle cx="4" cy="31" r="2.5" fill="#FFC107"/><circle cx="25" cy="31" r="2.8" fill="#fff"/>'
      + '</svg>';
  }
  function comboHTML(kind) {
    function chip(name, cls) {
      return '<span class="kchip ' + (cls || '') + '"><span data-pix="' + name + '"></span></span>';
    }
    function row(cls, label, type, chips) {
      return '<div class="combo-row ' + cls + '">' + comboSVG(type)
        + '<div class="combo-meta"><div class="combo-label">' + label + '</div>'
        + '<div class="combo-steps">' + chips + '</div></div></div>';
    }
    var a = row('', T('combo.airdash'), 'airdash',
      chip('jump') + '<span class="arr">›</span>' + chip('dash', 'mag'));
    var b = row('mag', T('combo.slidejump'), 'slidejump',
      chip('slide', 'amber') + '<span class="arr">›</span>' + chip('jump'));
    return kind === 'airdash' ? a : kind === 'slidejump' ? b : a + b;
  }
  function storyActive() { return !!(introQueue || dialogQueue); }
  // 遮罩统一复位：清掉淡入、淡出、闪烁与路线模态，避免跨场景残留吞点击
  function resetVeils() {
    clearTimeout(fadeBackdrop.timer);
    el.isBackdrop.classList.remove('on', 'off');
    $('game-root').classList.remove('route-sync');
    State.routeFx = null;
  }
  function clearIslandAnim() {
    el.island.classList.remove('idle', 'expanded', 'wide', 'full', 'reveal', 'swap', 'out', 'show', 'story', 'pop', 'route-panel');
    resetVeils();
    island.visible = false; island.manual = false; island.mode = 'expanded';
  }
  function showStoryIsland() {
    hideIsland();
    el.island.classList.remove('tone-mag', 'tone-amber', 'tone-danger');
    el.isIco.innerHTML = islandIconSVG('order');
    el.isTag.style.display = 'none'; el.isCombo.innerHTML = ''; el.isNum.textContent = '';
    island.visible = true;
    el.island.classList.add('story', 'show');
  }
  var storyDrain = false;
  function hideStoryIsland() {
    el.island.classList.remove('story', 'show', 'idle', 'expanded', 'wide', 'full', 'reveal', 'swap', 'out', 'pop',
      'tone-mag', 'tone-amber', 'tone-danger');
    resetVeils();
    island.visible = false; island.manual = false; island.mode = 'expanded';
    // 剧情结束的那一击：点击层先留一小会儿挡住穿透，再撤掉
    if (storyDrain) {
      setTimeout(function () { storyDrain = false; el.storyTap.style.display = 'none'; }, 160);
    } else el.storyTap.style.display = 'none';
  }
  function setStoryLine(who, text) {
    el.isTitle.textContent = T(who); el.isText.textContent = T(text);
    el.island.classList.remove('story'); void el.island.offsetWidth;
    el.island.classList.add('story');
  }
  // 收起态数字：教程编号 / 通知数值 / 自动从文案提取
  // 三态统一主标题：教程取动作名（dt），通知取事件名（title），不再把编号当标题
  function islandHeadTitle(item) {
    if (!item) return T('island.more');
    if (item.dt) return T(item.dt);
    if (item.title) return item.title;
    if (item.tk) return T(item.tk);
    return T('island.more');
  }
  function islandNum(item) {
    if (item.num != null) return String(item.num);
    if (item.tk) { var m = item.tk.match(/(\d+)$/); if (m) return m[1]; }
    var n = (item.title || '').match(/[+−-]?\d+/);
    return n ? n[0] : '';
  }
  // 是否有「更多详细信息」可展开成全屏态
  function islandHasDetail(item) { return !!item; }
  function islandDetailText(item) {
    if (!item) return '';
    if (item.dk) return T(item.dk);
    if (item.detail && typeof item.detail === 'string') return item.detail;
    // 全屏态本身已是完整信息，不再追加"下滑查看详情"之类的自指提示
    return item.xk ? T(item.xk) : (item.text || '');
  }
  function islandMetres(fromX) {
    return Math.max(0, Math.round(fromX / 10)) + T('island.meter');
  }
  function islandStepList(item, px) {
    var out = [], q = island.tutorialQueue || [], i, it;
    if (State.level === 0 && q.length) {
      // 后续动作直接取自真实教程锚点，标注当前项与提前弹出距离
      out.push({ name: islandHeadTitle(item),
        sub: T('island.stepNow'), now: true, no: islandNum(item) || '·' });
      for (i = 0; i < q.length && out.length < 6; i++) {
        it = q[i];
        if (px > it.target + 150) continue;
        out.push({ name: it.dt ? T(it.dt) : islandHeadTitle(it),
          sub: islandMetres(it.at - px), now: false, no: islandNum(it) || '' });
      }
      out.title = T('island.upcoming');
      return out;
    }
    // 非教程通知：给出本单通用要点，不编造不存在的地势
    var keys = ['island.brief1', 'island.brief2', 'island.brief3'];
    for (i = 0; i < keys.length; i++)
      out.push({ name: T(keys[i]), sub: i === 0 ? T('island.briefSub') : '', now: false, no: String(i + 1) });
    out.title = T('island.brief');
    return out;
  }
  function renderIslandDetail(item) {
    if (!item) { el.isDetail.innerHTML = ''; return; }
    // 路线选择：控件直接渲染在全屏态岛的详情区，不再有独立卡片与连接颈
    if (item.routePanel) { renderRouteDetail(); return; }
    var dtTitle = islandHeadTitle(item);
    var px = State.player ? State.player.x : 0;
    var target = item.target != null ? item.target : State.finishX;
    var dist = islandMetres(target - px);
    var order = T('order.' + clamp(State.level, 0, 3));
    var num = islandNum(item);
    var icon = islandIconSVG(item.icon || 'tip');

    var next = '<div class="dt-next dt-in">'
      + '<div class="dt-next-copy"><div class="dt-tag">' + T('island.next') + '</div>'
      + '<div class="dt-next-name">' + dtTitle + '</div>'
      + '<div class="dt-next-sub">' + order + ' · ' + T('island.stage') + '</div></div>'
      + '<span class="dt-next-ico">' + icon + '</span></div>';

    var metrics = '<div class="dt-metrics dt-in">'
      + '<div class="dt-metric"><div class="dt-val">' + fmtTime(State.timeLeft) + '</div><div class="dt-lbl">' + T('island.timeLeft') + '</div></div>'
      + '<div class="dt-metric"><div class="dt-val">' + dist + '</div><div class="dt-lbl">' + T('island.toTarget') + '</div></div>'
      + '<div class="dt-metric"><div class="dt-val">' + Math.round(State.pkg) + '%</div><div class="dt-lbl">' + T('island.integrity') + '</div></div>'
      + '</div>';

    var body = '<div class="dt-text dt-in">' + islandDetailText(item) + '</div>';
    var keys = keyGuideCardHTML(item.kg);
    var combo = item.combo ? '<div class="dt-combo dt-in">' + comboHTML(item.combo) + '</div>' : '';

    var steps = islandStepList(item, px), sh = '';
    for (var si = 0; si < steps.length; si++) {
      var st = steps[si];
      sh += '<div class="dt-step' + (st.now ? ' now' : '') + '">'
        + '<span class="dt-step-no">' + (st.no || (si + 1)) + '</span>'
        + '<div class="dt-step-copy"><div class="dt-step-name">' + st.name + '</div>'
        + (st.sub ? '<div class="dt-step-sub">' + st.sub + '</div>' : '') + '</div></div>';
    }
    var sec = '<div class="dt-sec dt-in">' + (steps.title || T('island.brief')) + '</div>';
    var stepBox = '<div class="dt-steps dt-in' + (steps.length <= 4 ? ' spread' : '') + '">' + sh + '</div>';
    var actions = '<div class="dt-actions dt-in"><div class="dt-chip dt-chip-main">'
      + (item.combo ? T('island.hintKeys') : T('island.hintAction'))
      + '</div><div class="dt-chip dt-chip-count">' + steps.length + ' ' + T('island.items') + '</div></div>';

    el.isDetail.innerHTML = next + metrics + body + keys + combo + sec + stepBox + actions;
    var chips = el.isDetail.querySelectorAll('[data-pix]');
    for (var ci = 0; ci < chips.length; ci++) chips[ci].innerHTML = pixSVG(chips[ci].getAttribute('data-pix'));
    syncDetailHint();
  }
  // 全平台滚动可读性：提示并入滑条上方那行，滚到底/不可滚时切回「上滑收起」
  function syncDetailHint() {
    var d = el.isDetail, hint = el.isFullHint;
    if (!d || !hint || !el.island.classList.contains('full')) {
      if (d) d.classList.remove('scrollable');
      if (hint) { hint.textContent = T('island.swipeUp'); hint.classList.remove('more'); }
      return;
    }
    if (el.island.classList.contains('route-panel')) {
      var rr = d.scrollHeight - d.clientHeight;
      // 底部留白也会计入 scrollHeight，只有真有按钮被裁才提示下滑
      var lb = d.querySelector('.route-btns .rbtn:last-child');
      var cut = lb ? lb.getBoundingClientRect().bottom > d.getBoundingClientRect().bottom + 2 : false;
      var rm = rr > 12 && cut && d.scrollTop < rr - 12;
      d.classList.toggle('scrollable', rm);
      hint.textContent = rm ? T('route.scroll') : T('route.choose');
      hint.classList.toggle('more', rm);
      return;
    }
    var rest = d.scrollHeight - d.clientHeight;
    var more = rest > 12 && d.scrollTop < rest - 12;
    hint.textContent = more ? T('island.scrollCue') : T('island.swipeUp');
    hint.classList.toggle('more', more);
    // 渐隐只在还有内容可读时出现，滚到底恢复完整显示
    d.classList.toggle('scrollable', more);
  }
  // 全屏态顶部条：标题 + 订单/时限状态，避免只剩一枚图标
  function islandFullHead(item) {
    if (!item) return;
    if (item.routePanel) {
      el.isTitle.textContent = T('route.title');
      el.isText.textContent = T('order.' + clamp(State.level, 0, 3)) + ' · ' + fmtTime(State.timeLeft);
      return;
    }
    // 顶条是面板状态（动作名已在下一步卡突出显示），避免同一屏重复同一标题
    el.isTitle.textContent = T('island.details');
    el.isText.textContent = T('order.' + clamp(State.level, 0, 3)) + ' · ' + fmtTime(State.timeLeft);
  }

  function islandPop() {
    clearTimeout(island.popTimer);
    el.island.classList.remove('pop'); void el.island.offsetWidth;
    el.island.classList.add('pop');
    island.popTimer = setTimeout(function () { el.island.classList.remove('pop'); }, 640);
  }
  // 小米岛式内容入场：图标 → 标题 → 正文 → 数字/徽章 → 附加面板，错峰浮出
  function replayIslandAnim(swap) {
    el.island.classList.remove('reveal', 'swap'); void el.island.offsetWidth;
    el.island.classList.add('reveal');
    if (swap) el.island.classList.add('swap');
  }
  function islandShow(item) {
    if (storyActive()) return;   // 剧情展开时不插播通知
    // 教程独占：接下来该做什么，不能被受伤/电池等实时通知打断
    if (island.cur && island.cur.locked && !item.force) return;
    item.dur = ISLAND_EXPAND;   // 所有弹出信息统一 3 秒
    if (island.cur && !item.prio && (!item.force || (island.cur.locked && !item.locked))) {
      if (item.prio) island.queue.unshift(item); else island.queue.push(item);
      if (island.queue.length > 3) island.queue.length = 3;
      return;
    }
    var wasVisible = island.visible, wasIdle = el.island.classList.contains('idle');
    island.cur = item; island.phase = 'expanded'; island.t = 0; island.dur = ISLAND_EXPAND;
    island.manual = false; island.mode = 'expanded';
    el.island.classList.remove('idle', 'full', 'out', 'pulling', 'route-panel');
    el.island.style.height = '';
    clearTimeout(fadeBackdrop.timer);
    el.isBackdrop.classList.remove('on', 'off');
    el.island.classList.add('expanded');
    el.island.classList.toggle('wide', !!item.combo);
    el.island.classList.toggle('guided', !!item.kg);
    el.isKeys.innerHTML = item.kg ? keyGuideBarHTML(item.kg) : '';
    el.island.classList.remove('tone-mag', 'tone-amber', 'tone-danger');
    if (item.tone) el.island.classList.add('tone-' + item.tone);
    el.isIco.innerHTML = islandIconSVG(item.icon || 'tip');
    islandApplyText(item);
    el.isNum.textContent = islandNum(item);
    el.island.classList.toggle('num-badge', islandNum(item) !== '');
    el.isTag.innerHTML = item.tag ? pixSVG(item.tag, true) : '';
    el.isTag.style.display = item.tag ? '' : 'none';
    el.isCombo.innerHTML = item.combo ? comboHTML(item.combo) : '';
    var chips = el.isCombo.querySelectorAll('[data-pix]');
    for (var ci = 0; ci < chips.length; ci++) chips[ci].innerHTML = pixSVG(chips[ci].getAttribute('data-pix'));
    renderIslandDetail(item);
    if (!wasVisible) {
      // 出现：从顶部弹簧落下
      island.visible = true;
      el.island.classList.remove('show'); void el.island.offsetWidth;
      el.island.classList.add('show');
      islandPop();
      replayIslandAnim(false);
    } else if (wasIdle) {
      // 从小胶囊原地撑开，不重新落一次
      replayIslandAnim(false);
    } else {
      // 已有通知：岛上内容做一次替换翻转
      replayIslandAnim(true);
    }
  }
  function islandApplyText(item) {
    if (!item) return;
    el.isTitle.textContent = islandHeadTitle(item);
    el.isText.textContent = item.xk ? T(item.xk) : (item.text || '');
  }
  // 收回：内容淡出，胶囊收缩成「只显示图标 + 数字」的收起态
  function collapseIsland() {
    if (!island.cur || island.phase !== 'expanded') return;
    island.phase = 'collapsed'; island.t = 0;
    island.manual = false; island.mode = 'idle';
    el.island.classList.remove('expanded', 'wide', 'full', 'reveal', 'swap', 'pulling');
    el.island.style.height = '';
    fadeBackdrop();
    el.island.classList.add('idle');
    syncDetailHint();
    el.isCombo.innerHTML = '';
    el.isKeys.innerHTML = '';
    el.island.classList.remove('guided');
    el.isNum.textContent = islandNum(island.cur);
    el.isTitle.textContent = island.cur.short || islandHeadTitle(island.cur);
    el.isText.textContent = '';
    el.isTag.style.display = 'none';
  }
  function finishIsland() {
    island.cur = null; island.phase = 'expanded'; island.t = 0;
    if (island.queue.length) { islandShow(island.queue.shift()); return; }
    // 通知结束 -> 整块上移淡出
    island.visible = false;
    el.island.classList.remove('reveal', 'swap', 'idle');
    el.island.classList.add('out');
    setTimeout(function () {
      if (!island.visible) el.island.classList.remove('show', 'idle', 'out');
    }, 380);
  }
  function islandNotify(title, text, icon, dur, tone, prio, tag, num) {
    islandShow({ title: title, text: text, icon: icon || 'tip', tag: tag || '', dur: dur || 2.4,
      tone: tone, prio: !!prio, num: num });
  }
  function hideIsland() {
    island.cur = null; island.queue.length = 0; island.t = 0; island.phase = 'expanded';
    clearIslandAnim();
    el.island.style.height = '';
    el.island.classList.remove('pulling');
    resetVeils();
    el.storyTap.style.display = 'none';
  }
  // ============ 灵动岛三态手势：上滑收起 / 点击展开 / 下滑看详情 ============
  function renderIslandCombo(item) {
    el.isCombo.innerHTML = item && item.combo ? comboHTML(item.combo) : '';
    var chips = el.isCombo.querySelectorAll('[data-pix]');
    for (var ci = 0; ci < chips.length; ci++) chips[ci].innerHTML = pixSVG(chips[ci].getAttribute('data-pix'));
  }
  // 尺寸过渡桥接：CSS 无法从 auto 过渡，先固定当前高度再换态
  function islandSizeBridge(swap, targetH) {
    var h0 = el.island.getBoundingClientRect().height;
    el.island.style.height = h0 + 'px';
    void el.island.offsetWidth;
    swap();
    void el.island.offsetWidth;
    el.island.style.height = targetH != null ? targetH + 'px' : '';
    if (targetH != null) {
      setTimeout(function () {
        if (!el.island.classList.contains('full')) el.island.style.height = '';
      }, 600);
    }
  }
  function islandToIdle() {
    if (!island.cur) return;
    island.phase = 'expanded'; island.t = 0; island.manual = false;
    collapseIsland();
  }
  function islandToExpanded() {
    if (!island.cur) return;
    var it = island.cur;
    var wasFull = el.island.classList.contains('full');
    island.manual = true; island.phase = 'expanded'; island.t = 0; island.mode = 'expanded';
    el.island.classList.remove('pulling');
    if (wasFull) {
      islandSizeBridge(function () {
        el.island.classList.remove('idle', 'full', 'out');
        el.isDetail.classList.remove('scrollable');
        el.island.classList.add('expanded', 'show');
        el.island.classList.toggle('wide', !!it.combo);
        fadeBackdrop();
      }, it.combo ? 126 : (it.kg ? (window.innerHeight <= 480 ? 84 : 96) : 58));
    } else {
      el.island.classList.remove('idle', 'full', 'out');
      el.isBackdrop.classList.remove('on', 'off');
      el.island.classList.add('expanded', 'show');
      el.island.classList.toggle('wide', !!it.combo);
    }
    syncDetailHint();
    islandApplyText(it);
    el.isNum.textContent = islandNum(it);
    el.island.classList.toggle('num-badge', it.num != null);
    el.isTag.innerHTML = it.tag ? pixSVG(it.tag, true) : '';
    el.isTag.style.display = it.tag ? '' : 'none';
    renderIslandCombo(it);
    // 三态往返都重建按键条，避免收起态清空后点开看不到键位
    el.island.classList.toggle('guided', !!it.kg);
    el.isKeys.innerHTML = it.kg ? keyGuideBarHTML(it.kg) : '';
    replayIslandAnim(false);
    Audio2.ui();
  }
  function fadeBackdrop() {
    if (!el.isBackdrop.classList.contains('on')) return;
    clearTimeout(fadeBackdrop.timer);
    el.isBackdrop.classList.remove('on');
    el.isBackdrop.classList.add('off');
    fadeBackdrop.timer = setTimeout(function () {
      if (!el.isBackdrop.classList.contains('on')) el.isBackdrop.classList.remove('off');
    }, 380);
  }
  function islandToFull() {
    if (!island.cur || !islandHasDetail(island.cur)) return false;
    island.manual = true; island.phase = 'expanded'; island.t = 0; island.mode = 'full';
    renderIslandDetail(island.cur);
    islandSizeBridge(function () {
      el.island.classList.remove('expanded', 'wide', 'idle', 'reveal', 'swap', 'out', 'pulling');
      el.island.classList.add('full', 'show');
      islandFullHead(island.cur);
      clearTimeout(fadeBackdrop.timer);
      el.isBackdrop.classList.remove('off');
      el.isBackdrop.classList.add('on');
    });
    syncDetailHint();
    // 尺寸过渡结束后再判一次滚动状态，避免过渡中量到 0 高度
    setTimeout(syncDetailHint, 620);
    Audio2.ui();
    return true;
  }
  function bindIslandGestures() {
    var g = { down: false, x: 0, y: 0, t: 0, id: null, pulling: false, locked: false, moved: 0,
      detail: null, lastY: 0 };
    function underPoint(x, y) {
      // 岛与内容层为 pointer-events:none，命中列表取不到；改用详情区的实际几何范围判定
      if (!el.island.classList.contains('full')) return null;
      var r = el.isDetail.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return null;
      return (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) ? el.isDetail : null;
    }
    function resetPull() { g.pulling = false; el.island.classList.remove('pulling'); }
    function endDrag() {
      g.down = false; g.locked = false;
      el.island.classList.remove('dragging');
      el.island.style.transform = '';
      resetPull();
    }
    el.isGesture.addEventListener('pointerdown', function (e) {
      if (!island.cur || !island.visible || dialogQueue || introQueue || island.routeMode) return;
      // 出现动画只在首次落下时播放；用户一上手就交还 transform 控制权
      clearTimeout(island.popTimer); el.island.classList.remove('pop');
      g.down = true; g.locked = false; g.moved = 0;
      g.x = e.clientX; g.y = e.clientY; g.t = performance.now(); g.id = e.pointerId;
      g.lastY = e.clientY; g.pulling = false;
      // 全屏详情列表已滚动时先让它滚，不抢岛手势（参考三态岛的 scroll 优先）
      g.detail = underPoint(e.clientX, e.clientY);
      // 只要列表还有内容没读完，就把这段手势交给详情滚动，避免被代理层吞掉
      if (g.detail && g.detail.scrollHeight - g.detail.clientHeight > 12) g.locked = true;
      el.island.classList.add('dragging');
      try { el.isGesture.setPointerCapture(e.pointerId); } catch (err) {}
    });
    el.isGesture.addEventListener('pointermove', function (e) {
      if (!g.down || storyActive()) return;
      var dy = e.clientY - g.y, dx = e.clientX - g.x;
      if (g.locked) {
        // 代理层 touch-action:none 挡掉原生滚动，这里手动把位移交给详情列表
        if (g.detail) {
          var before = g.detail.scrollTop;
          g.detail.scrollTop -= (e.clientY - g.lastY);
          if (g.detail.scrollTop !== before) syncDetailHint();
          // 已经滚到顶还继续上滑：解除锁定，把手势还给岛，用于上滑收起
          if (g.detail.scrollTop <= 0 && e.clientY - g.lastY < -2) {
            g.locked = false; g.y = e.clientY; g.t = performance.now();
            el.island.style.transform = '';
          }
        }
        g.lastY = e.clientY;
        return;
      }
      // 展开态下拉时把底部横杠拉成发光轨道，明示"松手展开全屏"
      if (island.mode === 'expanded' && dy > 6 && Math.abs(dy) > Math.abs(dx) * 0.85 && islandHasDetail(island.cur)) {
        g.pulling = true; el.island.classList.add('pulling');
      } else if (dy <= 4 && g.pulling) resetPull();
      if (g.locked) return;
      if (Math.abs(dy) > Math.abs(dx)) g.moved = dy;
      // 跟手位移只改 transform，不触发布局重排；全屏态阻尼略大，显得稳重
      var k = island.mode === 'full' ? (dy > 0 ? 0.30 : 0.22) : (dy > 0 ? 0.26 : 0.22);
      var off = Math.max(-90, Math.min(120, dy * k));
      el.island.style.transform = 'translate(-50%,0) translateY(' + off.toFixed(1) + 'px)';
    }, { passive: true });
    el.isGesture.addEventListener('pointerup', function (e) {
      if (!g.down) return;
      var dy = e.clientY - g.y, dx = e.clientX - g.x;
      var vel = dy / Math.max(1, performance.now() - g.t);
      var pulled = g.pulling, wasLocked = g.locked;
      endDrag();
      if (wasLocked) {
        syncDetailHint();
        // 列表已到顶时，这次手势里继续上滑的部分仍可收起岛
        if (g.detail && g.detail.scrollTop <= 0 && dy < -70) islandToIdle();
        return;
      }
      var vertical = Math.abs(dy) > Math.abs(dx) * 0.85;
      // 快速轻扫也算，但主判据是位移，避免误触
      var downEnough = dy > 60 || (dy > 30 && vel > 0.42) || (pulled && dy > 42);
      var upEnough = dy < -60 || (dy < -30 && vel < -0.42);
      if (Math.abs(dx) < 14 && Math.abs(dy) < 14) {          // 视为点击
        if (island.mode === 'idle') islandToExpanded();
        return;
      }
      if (!vertical) return;
      if (island.mode === 'idle') { if (dy > 50) islandToExpanded(); return; }
      if (island.mode === 'expanded') {
        if (downEnough) { if (islandToFull()) return; }
        else if (upEnough) { islandToIdle(); return; }
        return;
      }
      // 全屏态：上滑回缩小态，下滑回展开态
      if (upEnough || dy < -70) islandToIdle();
      else if (downEnough || dy > 70) islandToExpanded();
    });
    el.isGesture.addEventListener('wheel', function (e) {
      if (!el.island.classList.contains('full')) return;
      var d = underPoint(e.clientX, e.clientY);
      if (!d || d.scrollHeight - d.clientHeight <= 12) return;
      e.preventDefault();
      d.scrollTop += e.deltaY;
      syncDetailHint();
    }, { passive: false });
    el.isGesture.addEventListener('pointercancel', endDrag);
    el.isDetail.addEventListener('wheel', function (e) {
      if (!el.island.classList.contains('route-panel')) return;
      if (el.isDetail.scrollHeight - el.isDetail.clientHeight <= 12) return;
      e.preventDefault();
      el.isDetail.scrollTop += e.deltaY;
      syncDetailHint();
    }, { passive: false });
    el.isBackdrop.addEventListener('pointerdown', function (e) {
      if (island.routeMode) return;
      e.preventDefault(); islandToIdle();
    });
  }

  function updateIsland(dt) {
    if (storyActive()) return;   // 剧情态由点击推进，不参与 3 秒收起
    if (State.scene !== 'play' && !(State.scene === 'route' && island.routeMode)) {
      el.island.classList.remove('show', 'expanded', 'idle', 'full', 'pulling');
      syncDetailHint();
      el.island.style.height = '';
      el.isBackdrop.classList.remove('on', 'off'); return;
    }
    if (island.manual) return;   // 手势展开 / 全屏态由用户掌控，不自动收起
    if (island.cur) {
      island.t += dt;
      if (island.phase === 'expanded' && island.t >= ISLAND_EXPAND) collapseIsland();
      else if (island.phase === 'collapsed' && island.t >= ISLAND_IDLE) finishIsland();
    } else if (island.queue.length) islandShow(island.queue.shift());
  }
  // 教程内容：每条对应"接下来能干什么"，由关卡里的真实目标物决定弹出时机
  var TUTORIAL = {
    move:    { dt: 'tip.dt01', tk: 'tip.01', xk: 'tip.move', dk: 'tip.d01', kg: 'move', tag: 'tip', icon: 'move' },
    jump:    { dt: 'tip.dt02', tk: 'tip.02', xk: 'tip.jump', dk: 'tip.d02', kg: 'jump', tag: 'tip', icon: 'jump' },
    slide:   { dt: 'tip.dt04', tk: 'tip.04', xk: 'tip.slide', dk: 'tip.d04', kg: 'slide', tag: 'tip', icon: 'slide', tone: 'amber' },
    airdash: { dt: 'tip.dt03a', tk: 'tip.05', xk: 'tip.airdash', dk: 'tip.d03a', kg: 'airdash', short: 'C1',
      combo: 'airdash', tag: 'combo', icon: 'dash', tone: 'mag' },
    slidejump:{ dt: 'tip.dt03b', tk: 'tip.06', xk: 'tip.slidejump', dk: 'tip.d03b', kg: 'slidejump', short: 'C2',
      combo: 'slidejump', tag: 'combo', icon: 'slide', tone: 'amber' },
    battery: { dt: 'tip.dt05', tk: 'tip.03', xk: 'tip.battery', dk: 'tip.d05', kg: 'battery', tag: 'battery', icon: 'battery' },
    finish:  { dt: 'tip.dt06', tk: 'tip.07', xk: 'tip.finish', dk: 'tip.d06', kg: 'finish', tag: 'go', icon: 'go', tone: 'amber' }
  };
  function tutorialItem(key, at) {
    var base = TUTORIAL[key]; if (!base) return null;
    var it = { key: key, tkey: key, at: at };
    for (var k in base) it[k] = base[k];
    it.force = true; it.prio = true; it.locked = true;
    it.detail = true; it.dk = base.dk; it.tag = it.tag || 'tip';
    return it;
  }
  function startTutorialIsland() {
    island.tutorialQueue = [];
    var marks = State.marks || [];
    for (var i = 0; i < marks.length; i++) {
      var it = tutorialItem(marks[i].key, marks[i].at);
      if (it) { it.target = marks[i].target; island.tutorialQueue.push(it); }
    }
    islandShow(tutorialItem('move', 0));   // 开场的第一个灵动岛：摇杆移动
  }
  function stopTutorialIsland() { island.tutorialQueue.length = 0; }
  // 接下来能干什么就教什么：玩家接近目标物时提前弹出对应教程
  function updateTutorial() {
    if (State.level !== 0 || State.scene !== 'play' || storyActive()) return;
    var q = island.tutorialQueue;
    if (!q.length || !State.player) return;
    var px = State.player.x;
    // 已经跑过去的目标物不再教（接下来能干什么就教什么）
    while (q.length && px > q[0].target + 150) q.shift();
    if (!q.length) return;
    var it = q[0];
    if (px < it.at) return;
    if (island.manual || island.mode === 'full') return;
    if (island.cur) {
      if (island.cur.tkey === it.key) { q.shift(); return; }
      if (!island.cur.tkey && island.t < 0.8) return;   // 通知刚弹时给半秒
      if (island.cur.tkey && island.t < 1.3) return;     // 上一句至少看 1.3 秒
    }
    q.shift();
    islandShow(it);
  }

  // 右下角特技字幕：加分反馈不占用灵动岛，不打断教程与通知
  function showTrick(nameKey, pts, icon, tone) {
    var box = el.trickFeed; if (!box) return;
    var d = document.createElement('div');
    d.className = 'trick' + (tone ? ' ' + tone : '');
    d.innerHTML = '<span class="tr-ico">' + islandIconSVG(icon || 'combo') + '</span>'
      + '<span class="tr-name">' + T(nameKey) + '</span>'
      + '<span class="tr-pts">+' + pts + '</span>';
    box.appendChild(d);
    while (box.children.length > 2) box.removeChild(box.firstChild);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 1900);
  }

  // 连招达成反馈：分数走右下角字幕，灵动岛留给教程与状态通知
  function onCombo(type) {
    var air = type === 'airdash';
    State.score += 25; updateScore();
    var p = State.player;
    spark(p.x + p.w / 2, p.y + p.h / 2, '#FFC107', 6);
    Audio2.ui();
    showTrick(air ? 'combo.airdash' : 'combo.slidejump', 25, 'combo', air ? 'mag' : 'amber');
  }

  // ============ 继续游戏：当前这一单的进度快照 ============
  // 只存会话内进度：进入即开跑第一关，回到开始界面后可接着当前订单继续。
  function captureSave() {
    if (!State.player) return null;
    if (State.scene !== 'play' && State.scene !== 'pause' && State.scene !== 'route') return null;
    var s = {
      level: State.level, route: State.routeChosen || null,
      score: State.score, batteries: State.batteries, pkg: State.pkg,
      timeLeft: State.timeLeft, x: State.player.x, extended: !!State.extended,
      momentum: State.player.momentum, momDist: State.player.momDist,
      surge: State.player.surge, surgeK: State.player.surgeK,
      taken: [], done: [], grazed: [], tut: []
    };
    var i;
    for (i = 0; i < State.pickups.length; i++) if (State.pickups[i].taken) s.taken.push(i);
    for (i = 0; i < State.events.length; i++) if (State.events[i].done) s.done.push(i);
    for (i = 0; i < State.obstacles.length; i++) if (State.obstacles[i]._grazed) s.grazed.push(i);
    for (i = 0; i < island.tutorialQueue.length; i++) s.tut.push(island.tutorialQueue[i].key);
    State.save = s;
    return s;
  }
  function readSave() { return State.save || null; }
  function clearSave() { State.save = null; }
  // 本单已结算（送达/损毁/超时）时，把进度点推进到下一段可玩的起点：
  // 回到开始界面后「继续游戏」仍然可用，不会指向已完成的一单。
  function promoteSave(nextLevel) {
    var L = buildLevel(nextLevel, null);
    State.save = {
      level: nextLevel, route: null,
      score: State.score || 0, batteries: State.batteries || 0, pkg: 100,
      timeLeft: L.timeLimit, x: 120, extended: false,
      taken: [], done: [], grazed: [], tut: []
    };
  }
  // 从快照恢复：重建确定性关卡后覆盖进度，不重播已看过的新手教程
  function applyRestore(s) {
    State.score = s.score || 0; State.batteries = s.batteries || 0;
    State.pkg = clamp(s.pkg == null ? 100 : s.pkg, 0, 100);
    State.timeLeft = Math.max(1, s.timeLeft || 1);
    State.extended = !!s.extended;
    var p = State.player, landY = 420 - p.h;
    for (var i = 0; i < State.platforms.length; i++) {
      var pl = State.platforms[i];
      if (pl.type === 'rescue' || pl.plat) continue;
      if (s.x + p.w > pl.x && s.x < pl.x + pl.w) { landY = pl.y - p.h; break; }
    }
    p.x = clamp(s.x, 0, State.worldW - p.w); p.y = landY;
    p.vx = 0; p.vy = 0; p.onGround = true; p.coyote = COYOTE; p.invuln = 1.0;
    p.momentum = s.momentum || 0; p.momDist = s.momDist || 0;
    p.surge = s.surge || 0; p.surgeK = s.surgeK || 1;
    p.spawnX = p.x; p.spawnY = p.y;
    var k;
    if (s.taken) for (k = 0; k < s.taken.length; k++) if (State.pickups[s.taken[k]]) State.pickups[s.taken[k]].taken = true;
    if (s.done) for (k = 0; k < s.done.length; k++) if (State.events[s.done[k]]) State.events[s.done[k]].done = true;
    if (s.grazed) for (k = 0; k < s.grazed.length; k++) if (State.obstacles[s.grazed[k]]) State.obstacles[s.grazed[k]]._grazed = true;
    State.cam.x = p.x + p.w / 2 - (VIEW.w / State.cam.zoom) / 2;
    State.cam.y = p.y + p.h / 2 - (VIEW.h / State.cam.zoom) / 2;
    // 教程按剩余项接着走；队列为空即教程已结束，不再从头弹出
    island.tutorialQueue = [];
    if (State.level === 0 && s.tut && s.tut.length) {
      var marks = State.marks || [];
      for (var m = 0; m < marks.length; m++) {
        if (s.tut.indexOf(marks[m].key) < 0) continue;
        var it = tutorialItem(marks[m].key, marks[m].at);
        if (it) { it.target = marks[m].target; island.tutorialQueue.push(it); }
      }
    }
    updatePkg(); updateScore();
  }

  // ============ 关卡流程 ============
  function startLevel(idx, route, restore) {
    var L = buildLevel(idx, route);
    State.level = idx; State.theme = L.theme; State.themeCfg = THEMES[L.theme];
    State.worldW = L.worldW; State.finishX = L.finishX;
    State.platforms = L.platforms; State.obstacles = L.obstacles; State.particles = [];
    State.pickups = L.pickups; State.events = L.events; State.gaps = L.gaps;
    State.marks = L.marks || [];
    State.pkg = 100;                       // 任何重开路径都从满血包裹开始
    State.fallDmg = L.fallDmg; State.rescueY = L.rescueY;
    State.player = makePlayer(120, L.GROUND - 38);
    // 出生精确落到所在平台顶面：不留给物理首帧做落地过冲，画面不会先掉一段
    (function () {
      var p0 = State.player, best = null;
      for (var pi = 0; pi < L.platforms.length; pi++) {
        var pl = L.platforms[pi];
        if (pl.type === 'rescue' || pl.plat) continue;
        if (p0.x + p0.w > pl.x && p0.x < pl.x + pl.w) { if (!best || pl.y < best.y) best = pl; }
      }
      if (best) { p0.y = best.y - p0.h; p0.vy = 0; p0.onGround = true; p0.coyote = COYOTE; }
      p0.spawnX = p0.x; p0.spawnY = p0.y;
    })();
    State.player.invuln = 1.2;            // 出生保护：开局绝不无故扣血
    Input.left = Input.right = Input.jump = Input.slide = Input.dash = Input.e = false;
    Input._jumpLatch = false; Input._dashLatch = false; Input._slideLatch = false;
    Input.axis = 0; Input.jump = false; Input.jumpReq = false;
    for (var oi = 0; oi < L.obstacles.length; oi++) { L.obstacles[oi]._cd = 0; L.obstacles[oi]._grazed = false; }
    State.death = null; State.pickFlash = 0;
    State.hitStop = 0; State.hurtFlash = 0; State.shake = 0;
    if (el.pkgPct && el.pkgPct.parentNode) el.pkgPct.parentNode.classList.remove('hit');
    State.timeLeft = L.timeLimit; State.extended = false; State.routeChosen = route || null;
    State.currentOrder = L.orderName;
    State.cam.zoom = State.cam.baseZoom || 1;
    State.cam.x = State.player.x + State.player.w / 2 - (VIEW.w / State.cam.zoom) / 2;
    State.cam.y = State.player.y + State.player.h / 2 - (VIEW.h / State.cam.zoom) / 2;
    State.scene = 'play'; State.t = 0;
    resize();   // 按当前方向自适应舞台与控件
    el.order.textContent = L.orderName; el.hud.classList.remove('hidden');
    el.touch.classList.remove('veil');
    buildRain();
    Audio2.ensure(); Audio2.startRain(); Audio2.setMusic(State.themeCfg.music);
    Poki.gameStart(); Poki.gameplayStart();
    updatePkg();
    hideAllOverlays();
    hideIsland(); island.seen = {};
    if (restore) applyRestore(restore);
    else if (idx === 0) startTutorialIsland(); else stopTutorialIsland();
    captureSave();   // 任何进入关卡的路径都留下可继续的进度
    ensureLoop();
  }

  function buildRain() {
    State.rain = [];
    if (State.themeCfg && State.themeCfg.rain) for (var i = 0; i < 90; i++)
      State.rain.push({ x: Math.random() * VIEW.w, y: Math.random() * VIEW.h, s: 8 + Math.random() * 10, v: 500 + Math.random() * 300 });
  }

  var introQueue = null, introTimer = 0;
  function showIntro() {
    introQueue = INTRO.slice();
    showStoryIsland();
    nextIntro();
  }
  function nextIntro() {
    if (!introQueue || !introQueue.length) { introQueue = null; hideStoryIsland(); return; }
    var d = introQueue.shift();
    setStoryLine(d.who, d.text);
  }
  function onEPressed() { if (introQueue) { nextIntro(); Audio2.ui(); } else if (dialogQueue) advanceDialog(); }

  // 送达/剧情对话（阻塞玩法）：在灵动岛上向下展开
  var dialogQueue = null, dialogOnDone = null;
  function playDialog(list, onDone) {
    if (!list || !list.length) { if (onDone) onDone(); return; }
    hideIsland(); stopTutorialIsland();
    State.scene = 'dialogue'; Poki.gamePause(); Poki.gameplayStop(); Audio2.stopMusic();
    dialogQueue = list.slice(); dialogOnDone = onDone;
    el.hud.classList.add('hidden');
    showStoryIsland();
    el.storyTap.style.display = 'block';
    showDialogOne();
  }
  function showDialogOne() {
    var d = dialogQueue[0];
    setStoryLine(d.who, d.text);
  }
  function advanceDialog() {
    if (!dialogQueue) return;
    dialogQueue.shift();
    if (!dialogQueue.length) {
      storyDrain = true;
      dialogQueue = null;
      hideStoryIsland();
      el.hud.classList.remove('hidden');
      var cb = dialogOnDone; dialogOnDone = null;
      State.scene = 'play'; Poki.gameResume(); Poki.gameplayStart(); Audio2.setMusic(State.themeCfg.music);
      ensureLoop();
      if (cb) cb();
    } else showDialogOne();
  }
  // 阻塞式剧情：全屏任意处点击推进 / 跳过
  el.storyTap.addEventListener('pointerdown', function (ev) {
    ev.preventDefault(); if (dialogQueue) advanceDialog(); else if (introQueue) nextIntro();
  });
  // 捕获同一次点击的 click，避免结算卡片刚出现就被穿透点到按钮
  el.storyTap.addEventListener('click', function (ev) {
    ev.preventDefault(); ev.stopPropagation();
    if (storyDrain) { storyDrain = false; el.storyTap.style.display = 'none'; }
  }, true);
  // 序章浮动旁白同样支持任意处点击（操作控件与按钮除外，保证边看边能操作）
  document.addEventListener('pointerdown', function (ev) {
    if (!introQueue || dialogQueue) return;
    var t = ev.target;
    if (t && t.closest && t.closest('#touch, #pause-btn, .lang-switch')) return;
    nextIntro();
  }, true);

  // 脚底与下方最近平台面的距离：用于判定"真正离地"的空中突刺
  function airHeight(p) {
    var cx = p.x + p.w / 2, best = 1e9, foot = p.y + p.h;
    for (var i = 0; i < State.platforms.length; i++) {
      var pl = State.platforms[i];
      if (cx < pl.x || cx > pl.x + pl.w) continue;
      var d = pl.y - foot;
      if (d >= -4 && d < best) best = d;
    }
    return best === 1e9 ? 999 : best;
  }

  // ============ 物理 & 碰撞 ============
  // 突刺：前段保持峰值，后段柔和收速，总位移仍约 140px，但不再有硬切顿感
  var LUNGE_SPEED = 900, LUNGE_TIME = 0.18, LUNGE_HOLD = 0.10, LUNGE_CD = 0.12, LUNGE_BUF = 0.15;
  var COYOTE = 0.13, JUMP_BUF = 0.13;   // 土狼时间与跳跃缓冲：落地前/离地前的输入都算数
  // 连续重力：按住上升轻、松开上升重、下落略沉，顶点按 |vy| 平滑缓释，无阈值阶跃
  var G_UP_HOLD = 0.80, G_UP_RELEASE = 1.62, G_DOWN = 1.10, G_APEX = 0.20;
  // 滑铲：一按即发的三段式位移——铲冲(定速) → 贴地(衰减滑行) → 起身(自动站立)
  var SLIDE_DROP = 19;                       // 下压幅度：碰撞体 38 -> 19（主角一半高）
  var SLIDE_DUR = 0.56;                      // 一次滑铲的完整时长，不依赖按住
  var SLIDE_BURST = 0.20, SLIDE_BURST_SPEED = 720;   // 铲冲段：常速的两倍
  var SLIDE_GLIDE_K = 0.92;                  // 贴地段末速（常速的比例）
  var SLIDE_LEAP_GRACE = 0.24;               // 起身后的补按余量
  var SLIDE_LEAP_VX = 1.30, SLIDE_LEAP_GLIDE = 0.45;  // 铲跃：把滑铲动量转成远跳
  // 贴地动能：滑铲按行进距离蓄格，起身转成一段顺势加速；接突刺/铲跃时消费
  var MOM_MAX = 3, MOM_STEP = 75;      // 每 75px 一格，一次完整滑铲可蓄满 3 格
  var SURGE_BASE = 0.30, SURGE_PER = 0.26, SURGE_SPEED = 0.09;
  function updatePlayer(dt) {
    var p = State.player;
    var heavy = State.pkg < 30;           // 残血减速
    var baseSpeed = heavy ? 250 : 360;
    var maxSpeed = baseSpeed;
    var accel = 1800, fric = 2000;
    // 顺势：起身后的短时地面加速，可自由接跳/突刺/再滑铲
    if (p.surge > 0) {
      p.surge = Math.max(0, p.surge - dt);
      maxSpeed *= p.surgeK; accel *= 1.12;
      if (p.surge <= 0) p.surgeK = 1;
    }
    // 水平：键盘布尔 + 摇杆连续轴（拉得越远跑得越快）
    var kb = (Input.right ? 1 : 0) - (Input.left ? 1 : 0);
    var move = kb !== 0 ? kb : clamp(Input.axis || 0, -1, 1);
    var mag = Math.min(1, Math.abs(move));
    maxSpeed *= 0.55 + 0.45 * mag;
    accel *= 0.55 + 0.45 * mag;
    // 空中加速度略低，保留一点惯性；反向输入时给换向加成，掉头不再拖沓
    if (!p.onGround) accel *= 0.84;
    if (mag > 0.12 && p.vx * move < -40) accel *= 1.65;
    if (mag > 0.12) p.vx += accel * dt * (move > 0 ? 1 : -1);
    else { if (p.vx > 0) p.vx = Math.max(0, p.vx - fric * dt); else p.vx = Math.min(0, p.vx + fric * dt); }
    // 铲跃惯性期间放宽速度上限，并随惯性末段平滑收回常速，避免结束帧被砍一刀
    var glideFade = p.jumpGlide > 0 ? clamp(p.jumpGlide / 0.14, 0, 1) : 0;
    var velCap = maxSpeed * (1 + (Math.max(1, p.jumpGlideK || 1) - 1) * glideFade);
    if (!p.dashing) p.vx = clamp(p.vx, -velCap, velCap);
    // 铲跃：惯性辅助而非硬性覆盖，末段平滑回落到常速，反按可收力
    if (p.jumpGlide > 0) {
      p.jumpGlide -= dt;
      if (!p.onGround) {
        var dirG = p.slideDir || 1;
        var fade = clamp(p.jumpGlide / 0.14, 0, 1);
        var tgt = dirG * (maxSpeed + (baseSpeed * (p.jumpGlideK || 0.86) - maxSpeed) * fade);
        if (mag > 0.12 && dirG * move < 0) tgt *= 0.74;
        p.vx += (tgt - p.vx) * Math.min(1, dt * 20);
      } else { p.jumpGlide = 0; p.jumpGlideK = 0; }
    }
    // 朝向：静止时突刺朝角色面向的方向，不再沿用上一次突刺方向
    if (move > 0.12) p.face = 1; else if (move < -0.12) p.face = -1;
    else if (p.vx > 40) p.face = 1; else if (p.vx < -40) p.face = -1;
    if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
    // 突刺：每按一下只前冲一小段；短冷却让节奏清楚，避免极短连点抖动
    if (Input.dash) { Input.dash = false; p.dashBuf = LUNGE_BUF; }
    else if (p.dashBuf > 0) p.dashBuf = Math.max(0, p.dashBuf - dt);
    if (p.dashBuf > 0 && p.dashCd <= 0 && !p.dashing) {
      p.dashBuf = 0;
      {
        var dd = move > 0.12 ? 1 : (move < -0.12 ? -1 : p.face);
        // 铲刺：带着贴地动能突刺，冲程按格数延长，动能在此消费
        var spent = p.momentum;
        p.dashDur = LUNGE_TIME + spent * 0.05;
        p.dashT = p.dashDur; p.dashing = true; p.dashDir = dd;
        p.dashCd = p.dashDur + LUNGE_CD;
        if (spent > 0) {
          p.momentum = 0; p.momDist = 0;
          State.score += 8 * spent; updateScore();
          showTrick('trick.slideLunge', 8 * spent, 'dash', 'amber');
          Audio2.ui();
        }
        p.vx = dd * LUNGE_SPEED; Audio2.dash();
        spark(p.x + p.w / 2 - dd * 14, p.y + p.h / 2, State.themeCfg.neon, 4);
        if (!p.onGround && !p.airLunged && airHeight(p) >= 30) {
          p.airLunged = true; onCombo('airdash');   // 离地一定高度才成立，每次跳跃只计一次
        }
      }
    }
    if (p.dashing) {
      var elapsed = p.dashDur - p.dashT;
      p.dashT -= dt;
      if (elapsed < LUNGE_HOLD) p.vx = p.dashDir * LUNGE_SPEED;
      else {
        var dk = clamp((elapsed - LUNGE_HOLD) / (p.dashDur - LUNGE_HOLD), 0, 1);
        var endK = 0.58 + 0.30 * mag;
        p.vx = p.dashDir * (LUNGE_SPEED + (maxSpeed * endK - LUNGE_SPEED) * (1 - Math.pow(1 - dk, 1.6)));
      }
      if (p.dashT <= 0) { p.dashT = 0; p.dashing = false; }
    }
    // 滑铲：一按即发；贴地滑行中再按一次可续铲一段（一次动作最多续一次）
    var slideReq = Input.slide;
    Input.slide = false;                    // 请求只消费一次，快速点按也不丢
    if (slideReq && p.onGround) {
      var sd = move > 0.12 ? 1 : (move < -0.12 ? -1 : (p.vx < -20 ? -1 : 1));
      if (p.sliding && p.slideT >= 0.22 && p.slideChain < 1) {
        p.slideChain++; p.slideT = 0; p.slideLungeT = SLIDE_BURST; p.slideDir = sd;
        p.vx = sd * SLIDE_BURST_SPEED;
        Audio2.slideChain();
        spark(p.x + (sd > 0 ? 2 : p.w - 2), p.y + p.h, State.themeCfg.neon2, 4);
      } else if (!p.sliding) {
        p.sliding = true; p.slideT = 0; p.y += SLIDE_DROP;
        p.slideDir = sd; p.slideLungeT = SLIDE_BURST; p.slideChain = 0;
        p.slideInitiated = true; p.slideGrace = 0;
        p.vx = sd * SLIDE_BURST_SPEED;
        Audio2.slide();
        spark(p.x + (sd > 0 ? 2 : p.w - 2), p.y + p.h, State.themeCfg.neon2, 4);
      }
    }
    if (p.sliding) {
      p.slideT += dt; p.h = 38 - SLIDE_DROP;
      p.slideLungeT = Math.max(0, p.slideLungeT - dt);
      if (!p.dashing) {
        // 反按收力、顺按加力：动作仍走完三段，但手上有即时响应
        var sMod = 1;
        if (mag > 0.12) sMod = p.slideDir * move < 0 ? 0.78 : 1.06;
        if (p.slideT < SLIDE_BURST) p.vx = p.slideDir * SLIDE_BURST_SPEED * sMod;
        else {
          var sk = clamp((p.slideT - SLIDE_BURST) / (SLIDE_DUR - SLIDE_BURST), 0, 1);
          p.vx = p.slideDir * (SLIDE_BURST_SPEED
            + (baseSpeed * SLIDE_GLIDE_K - SLIDE_BURST_SPEED) * (1 - Math.pow(1 - sk, 1.6))) * sMod;
        }
      }
      // 时间到自动起身，脚底保持在平台面上（避免缩身瞬间悬空）
      if (p.slideT >= SLIDE_DUR) {
        p.y -= SLIDE_DROP; p.h = 38; p.sliding = false;
        p.slideLungeT = 0; p.slideGrace = SLIDE_LEAP_GRACE;
        // 起身顺势：动能格数决定加速时长与幅度
        if (p.momentum > 0 && p.onGround) {
          p.surge = SURGE_BASE + SURGE_PER * p.momentum;
          p.surgeK = 1 + SURGE_SPEED * p.momentum;
          Audio2.surge();
          spark(p.x + p.w / 2, p.y + p.h, State.themeCfg.neon2, 4);
        }
      }
    } else if (p.slideGrace > 0) {
      p.slideGrace -= dt;
      if (p.slideGrace <= 0) p.slideInitiated = false;   // 余量用尽，连招窗口关闭
    }
    // 跳跃缓冲：落地前按下的跳跃请求保留一小段时间，落地自动接上
    if (Input.jumpReq) { Input.jumpReq = false; p.jumpBuf = JUMP_BUF; }
    else if (p.jumpBuf > 0) p.jumpBuf = Math.max(0, p.jumpBuf - dt);
    var canJump = p.onGround || p.coyote > 0;
    if (p.jumpBuf > 0 && canJump) {
      p.jumpBuf = 0;
      p.jumpHoldT = 0.09; p.holdBlend = 1;
      var inSlide = p.sliding;
      var linked = p.slideInitiated && (inSlide || p.slideGrace > 0);
      if (linked) onCombo('slidejump');   // 滑铲中起跳，或起身余量内补按
      p.slideGrace = 0; p.slideInitiated = false;
      // 起跳瞬间先收身，避免低伏碰撞体在离地后才回弹
      if (p.sliding) { p.y -= SLIDE_DROP; p.h = 38; }
      p.sliding = false; p.slideLungeT = 0; p.slideChain = 0;
      p.vy = (heavy ? -700 : -820) * (linked ? 0.93 : 1);
      if (linked && inSlide) {
        // 铲跃：把滑铲的动量转成一次远跳，跨过梁后紧跟的缺口
        p.vx = p.slideDir * baseSpeed * SLIDE_LEAP_VX;
        p.jumpGlide = SLIDE_LEAP_GLIDE; p.jumpGlideK = SLIDE_LEAP_VX;
        if (p.momentum > 0) {
          State.score += 8 * p.momentum; updateScore();
          showTrick('trick.slideLeap', 8 * p.momentum, 'slide', 'amber');
          p.jumpGlide += 0.06 * p.momentum;
          p.momentum = 0; p.momDist = 0;
        }
        Audio2.slideLeap();
        spark(p.x + p.w / 2, p.y + p.h, State.themeCfg.neon, 5);
      } else if (linked) { p.jumpGlide = 0.18; p.jumpGlideK = 0.86; }
      p.onGround = false; p.coyote = 0; Audio2.jump();
      spark(p.x + p.w / 2, p.y + p.h, State.themeCfg.neon2, linked ? 5 : 4);
    }
    // 可变跳高靠连续重力实现，绝不直接改 vy：松手只是让上升段重力平滑变大
    if (p.jumpHoldT > 0) p.jumpHoldT = Math.max(0, p.jumpHoldT - dt);
    var wantHold = (Input.jump || p.jumpHoldT > 0) && p.vy < 0 ? 1 : 0;
    p.holdBlend += (wantHold - p.holdBlend) * Math.min(1, dt * 16);
    var g = 2300;
    if (p.sliding) g = 2800;
    else {
      var apex = clamp(1 - Math.abs(p.vy) / 300, 0, 1);   // 顶点附近平滑缓释，无硬阈值
      var upK = G_UP_RELEASE + (G_UP_HOLD - G_UP_RELEASE) * p.holdBlend;
      // 上升/下降重力按 vy 平滑交接，不在过顶点那一帧硬切
      var cross = clamp((p.vy + 70) / 140, 0, 1);
      g *= (upK + (G_DOWN - upK) * cross) * (1 - G_APEX * apex);
      // 空中突刺只做水平位移，纵向仅极轻调整，避免把跳跃弧线拉高成"飘"
      if (p.dashing && !p.onGround) g *= 0.96;
    }
    p.vy += g * dt; if (p.vy > 1400) p.vy = 1400;
    var wasAir = !p.onGround, fallVy = p.vy;
    // 位移 + 碰撞（平台顶面支撑）
    p.x += p.vx * dt;
    // 贴地蓄势：按本帧真实水平位移攒动能格，续铲不清零；起身在滑铲块内已判定
    if (p.sliding) {
      p.momDist += Math.abs(p.vx) * dt;
      while (p.momDist >= MOM_STEP && p.momentum < MOM_MAX) {
        p.momDist -= MOM_STEP; p.momentum++;
        Audio2.momentum(p.momentum);
      }
      if (p.momentum >= MOM_MAX) p.momDist = 0;
    }
    var prevY = p.y, prevVy = p.vy;
    p.y += p.vy * dt;
    if (p.x < 0) { p.x = 0; p.vx = 0; }
    if (p.x + p.w > State.worldW) { p.x = State.worldW - p.w; p.vx = 0; }

    p.onGround = false;
    var allPlat = [];
    for (var i = 0; i < State.platforms.length; i++) allPlat.push(State.platforms[i]);
    for (var m = 0; m < State.obstacles.length; m++) if (State.obstacles[m].plat) allPlat.push(State.obstacles[m]);
    for (var s = 0; s < allPlat.length; s++) {
      var pl = allPlat[s];
      if (p.x + p.w > pl.x && p.x < pl.x + pl.w) {
        var feetPrev = prevY + p.h, feetNow = p.y + p.h;
        // 支撑钉住：站在平台面上时每帧把脚底对齐，杜绝加载长帧造成的下沉累积
        var supported = prevVy >= 0 && feetPrev <= pl.y + 1.5 && feetNow >= pl.y
          && feetNow - pl.y < 12;
        if (supported || (prevVy >= 0 && feetPrev <= pl.y + 1 && feetNow >= pl.y)) {
          p.y = pl.y - p.h; p.vy = 0; p.onGround = true; p.coyote = COYOTE;
          if (pl.plat) p.x += (pl.dx || 0); // 站在移动平台上随动
        }
      }
    }
    if (!p.onGround && p.coyote > 0) p.coyote -= dt;
    if (p.onGround && wasAir && fallVy > 420 && p.landT <= 0) {
      p.landT = 0.16;
      State.particles.push({ x: p.x + p.w / 2, y: p.y + p.h, vx: 0, vy: 0,
        life: 0.28, life0: 0.28, color: State.themeCfg.neon2, ring: true, maxR: 44 });
      spark(p.x + p.w / 2, p.y + p.h, State.themeCfg.neon2, 3);
    }
    if (p.landT > 0) p.landT = Math.max(0, p.landT - dt);
    // 悬浮摩托 bob
    p.bob += dt;

    // 掉入深坑：很浅就判定并复位，避免"站着站着往下坠一大截"
    var floorRef = State.rescueY ? State.rescueY + 90 : 600;
    if (p.y > floorRef) {
      damage(State.fallDmg || 20, p.x, floorRef);
      // 直接推进到该缺口的右岸落地缓冲区，不会反复掉进同一个坑
      var gap = null;
      for (var gi2 = 0; gi2 < (State.gaps || []).length; gi2++) {
        var gg2 = State.gaps[gi2];
        if (p.x >= gg2.l - 40 && p.x <= gg2.r + 260) { gap = gg2; break; }
      }
      var landX = gap ? gap.r + 60 : 120, landY = 420;
      for (var q = 0; q < State.platforms.length; q++) {
        var pl2 = State.platforms[q];
        if (pl2.type === 'rescue') continue;
        if (landX >= pl2.x && landX <= pl2.x + pl2.w) { landY = pl2.y; break; }
      }
      if (!gap) {
        var best = null;
        for (var q2 = 0; q2 < State.platforms.length; q2++) {
          var pl3 = State.platforms[q2];
          if (pl3.type === 'rescue') continue;
          if (pl3.x + pl3.w <= p.x + 30 && (!best || pl3.x + pl3.w > best.x + best.w)) best = pl3;
        }
        if (best) { landX = Math.max(best.x + 20, best.x + best.w - 110); landY = best.y; }
      }
      p.x = landX; p.y = landY - p.h - 4;
      p.vy = 0; p.vx = 0; p.onGround = true; p.coyote = COYOTE; p.invuln = 0.8;
      p.spawnX = p.x; p.spawnY = p.y;
      spark(p.x + p.w / 2, p.y + p.h, State.themeCfg.neon2, 4);
    }
    if (p.invuln > 0) p.invuln -= dt;
  }

  function damage(v, x, y) {
    if (v <= 0 || State.scene !== 'play') return false;
    if (State.player && State.player.invuln > 0) return false;   // 复位后的短暂无敌，防止连环扣血
    var dir = (State.player && x < State.player.x + State.player.w / 2) ? 1 : -1;
    State.hitDir = dir;                        // 受力/击退方向，用于震动与光带偏转
    if (State.player) State.player.invuln = Math.max(State.player.invuln || 0, 0.75);
    State.hitStop = 0.09; State.hurtFlash = 1;
    if (State.player) State.player.hurtT = 0.30;
    State.pkg = Math.max(0, State.pkg - v);
    updatePkg();
    State.shake = Math.min(22, State.shake + 6 + v * 0.5);
    impactBurst(x, y, State.hitDir);
    Audio2.hurt();
    var pill = el.pkgPct && el.pkgPct.parentNode;
    if (pill) { pill.classList.remove('hit'); void pill.offsetWidth; pill.classList.add('hit'); }
    islandNotify(T('island.damage', { v: v }), T('island.avoid'), 'warn', 2.2, 'danger', true, 'warn', '−' + v);
    if (State.pkg <= 0) failOrder(T('reason.destroyed'));
    return true;
  }

  function updateObstacles(dt) {
    var p = State.player;
    for (var i = 0; i < State.obstacles.length; i++) {
      var o = State.obstacles[i];
      if (o.type === 'drone') {
        o.x += o.dir * o.spd * dt;
        if (o.x > o.cx + o.range) o.dir = -1;
        if (o.x < o.cx - o.range) o.dir = 1;
      } else if (o.type === 'laser') {
        o.phase += dt;
        var cyc = o.onT + o.offT;
        var tt = o.phase % cyc; o.on = tt < o.onT;
      } else if (o.type === 'mover') {
        o.phase += dt;
        var base = o.baseX || (o.baseX = o.x);
        var off = Math.sin(o.phase * o.spd / 60) * o.range;
        o.dx = (o.x - (base + off)) * -1; // 记录本帧位移供玩家随动
        o.x = base + off;
      }
      // 玩家碰撞
      var active = true;
      if (o.type === 'laser' && !o.on) active = false;
      if (o.plat) continue; // 移动平台不做伤害
      // 贴地穿越：从任何悬空障碍下缘铲过，每道只计一次，并蓄一格动能
      // 下缘高于滑铲头顶（GROUND - 19）才算真从下方通过，落地立柱不计
      var clearance = (o.y + o.h) <= State.platforms[0].y - 20;
      if (!o._grazed && p.sliding && p.h < 38 && clearance
          && p.x + p.w > o.x && p.x < o.x + o.w && p.y >= o.y + o.h - 3) {
        o._grazed = true;
        State.score += 15; updateScore();
        if (p.momentum < MOM_MAX) { p.momentum++; p.momDist = 0; Audio2.momentum(p.momentum); }
        spark(p.x + p.w / 2, p.y + p.h, State.themeCfg.neon2, 4);
        showTrick('trick.graze', 15, 'slide', 'amber');
      }
      o._cd = o._cd || 0;
      // 接触伤害走冷却：贴合期间每帧扣血会把包裹瞬间清空
      if (active && o._cd <= 0 && aabb(p.x, p.y, p.w, p.h, o.x, o.y, o.w, o.h)) {
        if (damage(o.hurt, p.x + p.w / 2, p.y + p.h / 2)) {
          p.vx = 260 * (State.hitDir || -1); p.vy = -300; o._cd = 0.75; p.invuln = 0.75;  // 定向击退 + 全局受击无敌
        }
      }
      if (o._cd > 0) o._cd -= dt;
    }
  }

  function aabb(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function updatePickups(dt) {
    var p = State.player;
    for (var i = 0; i < State.pickups.length; i++) {
      var u = State.pickups[i];
      if (u.taken) continue;
      var px = p.x, py = p.y, pw = p.w, ph = p.h;
      if (p.sliding) {
        py -= 12; ph += 24; pw += 18;
        // 前方 70px 内顺路收取，不必精确对位
        if (p.slideDir > 0) pw += 70; else { px -= 70; pw += 70; }
        if (p.slideDir < 0) px -= 18;
      }
      if (aabb(px, py, pw, ph, u.x, u.y, 24, 24)) {
        u.taken = true;
        if (u.type === 'battery') {
          State.batteries += 1; State.score += u.val;
          State.pkg = Math.min(100, State.pkg + 4); updatePkg();   // 长关卡续航：电池同时补一点完整度
          pickupBurst(u.x, u.y, u.val);
          showTrick('trick.battery', u.val, 'battery', 'amber');
        }
        else if (u.type === 'chip') {
          State.score += u.val; spark(u.x, u.y, '#FFC107', 6); Audio2.deliver();
          showTrick('trick.chip', u.val, 'chip', 'mag');
        }
        updateScore();
      }
    }
  }

  function updateEvents(dt) {
    var p = State.player;
    for (var i = 0; i < State.events.length; i++) {
      var e = State.events[i];
      if (e.done) continue;
      if (e.type === 'route' && p.x > e.x) { e.done = true; offerRoute(e.x); }
    }
  }

  // ============ 相机 ============
  function updateCamera(dt) {
    var p = State.player;
    var targetZoom = (State.cam.baseZoom || 1) * (1 - 0.045 * (State.speedK || 0))
      * (p.dashing ? 0.97 : 1);   // 高速轻微拉远：只改视场，不改步速
    State.cam.zoom = lerp(State.cam.zoom, targetZoom, 1 - Math.pow(0.001, dt));
    var vw = VIEW.w / State.cam.zoom, vh = VIEW.h / State.cam.zoom;
    // 主角始终锁定屏幕正中心（含冲刺缩放补偿）
    State.cam.x = p.x + p.w / 2 - vw / 2;
    State.cam.y = p.y + p.h / 2 - vh / 2;
  }

  // ============ 主循环 ============
  function ensureLoop() { if (!State.loopId) { State.lastTs = performance.now(); State.loopId = requestAnimationFrame(frame); } }

  function updateRain(dt) {
    if (!State.themeCfg || !State.themeCfg.rain) return;
    for (var i = 0; i < State.rain.length; i++) {
      var r = State.rain[i]; r.y += r.v * dt; r.x -= 120 * dt;
      if (r.y > VIEW.h) { r.y = -10; r.x = Math.random() * VIEW.w + 100; } if (r.x < -20) r.x = VIEW.w;
    }
  }
  function updateParticles(dt) {
    if (State.pickFlash > 0) State.pickFlash = Math.max(0, State.pickFlash - dt * 2.6);
    for (var k = State.particles.length - 1; k >= 0; k--) {
      var pt = State.particles[k]; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
    if (!pt.ring && !pt.float) pt.vy += 600 * dt;
    pt.life -= dt;
      if (pt.shard) { pt.rot += pt.vr * dt; pt.vx *= (1 - 1.4 * dt); }
      if (pt.life <= 0) State.particles.splice(k, 1);
    }
  }
  function frame(ts) {
    // rAF 的 ts 可能早于 ensureLoop 里记的 performance.now()，必须双向钳制：
    // 负 dt 会把重力反向积分，让主角开局瞬间"掉"出地面再被复位
    var realDt = Math.max(0, Math.min(0.25, (ts - State.lastTs) / 1000)); State.lastTs = ts;
    var sceneAtStart = State.scene;
    var rawDt = Math.max(0, Math.min(0.033, realDt)), dt = rawDt;
    // 命中顿帧：物理与倒计时暂停约 0.09 秒，冲击闪屏与震动照常走真实时钟
    if (State.hitStop > 0) { State.hitStop = Math.max(0, State.hitStop - realDt); dt = 0; }
    if (State.hurtFlash > 0) State.hurtFlash = Math.max(0, State.hurtFlash - realDt * 3.4);
    if (State.player && State.player.hurtT > 0) State.player.hurtT = Math.max(0, State.player.hurtT - realDt);
    // 全屏态读详情时冻结玩法与画面，玻璃层不被逐帧重算
    if (island.mode === 'full') { State.loopId = requestAnimationFrame(frame); return; }
    State.t += dt;
    if (State.scene === 'play') {
      updatePlayer(dt); updateObstacles(dt); updatePickups(dt); updateEvents(dt);
      var sp = Math.abs(State.player.vx);
      var sk = clamp((sp - 55) / 290, 0, 1) * (State.player.dashing ? 1.35 : 1);
      State.speedK += (clamp(sk, 0, 1) - State.speedK) * Math.min(1, dt * 7);
      updateCamera(dt);
      // 倒计时
      var prev = State.timeLeft; State.timeLeft -= dt;
      if (Math.ceil(prev) !== Math.ceil(State.timeLeft) && State.timeLeft <= 10 && State.timeLeft > 0) Audio2.tick();
      if (State.timeLeft <= 0) onTimeout();
      // 残血冒烟
      if (State.pkg < 30) { var p = State.player; if (Math.random() < 0.5) smoke(p.x + 8, p.y + 10); }
      // 终点
      if (State.player.x + State.player.w > State.finishX) deliverDone();
      // 震动衰减
      if (State.player && State.player.onGround) State.player.airLunged = false;
    if (State.shake > 0) State.shake = Math.max(0, State.shake - rawDt * 34);
      updateRain(dt); updateParticles(rawDt);
      updateTutorial();
      updateIsland(realDt);
      updateHudLive();
      // 低频刷新进度快照：教程推进、拾取、行进位置都能被"继续游戏"带走
      if (!State._saveTs || ts - State._saveTs > 1200) { State._saveTs = ts; captureSave(); }
    } else if (State.scene === 'dying' && State.death) {
      var d = State.death;
      d.t = (performance.now() - d.start) / 1000;   // 真实时钟：低帧率下演出不被拉长
      State.cam.zoom = lerp(State.cam.zoom, 1.08, 1 - Math.pow(0.05, dt));
      if (State.shake > 0) State.shake = Math.max(0, State.shake - rawDt * 22);
      updateRain(dt); updateParticles(rawDt);
      if (d.t >= d.dur) showFailResult(d.reason);
    }
    if (sceneAtStart !== 'play') updateIsland(realDt);
    render();
    if (State.scene === 'play' || State.scene === 'dialogue' || State.scene === 'dying') { State.loopId = requestAnimationFrame(frame); }
    else State.loopId = 0;
  }

  // 静态渐变缓存：天空、平台顶面与湿润反光按参数索引复用，
  // 高低平台交错时不再在同一帧内反复重建渐变
  var skyGrad = null, skyGradKey = '';
  var platCache = Object.create(null), reflCache = Object.create(null);

  // ============ 渲染 ============
  var floatFonts = Object.create(null);
  function render() {
    var w = VIEW.w, h = VIEW.h, tc = State.themeCfg || THEMES.roof;
    // 天空
    var sk = tc.sky0 + '|' + tc.sky1 + '|' + h;
    if (sk !== skyGradKey) {
      skyGradKey = sk; skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0, tc.sky0); skyGrad.addColorStop(1, tc.sky1);
    }
    ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, w, h);

    if (State.scene === 'menu') { drawParallax(0, tc, 1); drawLiquidLenses(); return; }

    ctx.save();
    var sx = 0, sy = 0;
    if (State.shake > 0) {
      sx = (Math.random() * 2 - 1) * State.shake + (State.hitDir || -1) * State.shake * 0.45 * (State.hurtFlash || 0);
      sy = (Math.random() * 2 - 1) * State.shake * 0.7;
    }
    State._sx = sx; State._sy = sy;
    ctx.translate(sx, sy);
    ctx.scale(State.cam.zoom, State.cam.zoom);
    ctx.translate(-State.cam.x, -State.cam.y);

    var cx = State.cam.x, cy = State.cam.y;
    drawParallax(cx, tc, 0.3);
    drawBackgroundProps(cx, cy, tc);
    // 平台
    for (var i = 0; i < State.platforms.length; i++) {
      var pl = State.platforms[i];
      if (pl.x + pl.w < cx - 40 || pl.x > cx + w + 40) continue;
      var pd = Math.max(pl.h, 720);   // 平台延伸出画布，避免下缘出现天空色横带
      ctx.fillStyle = tc.ground; ctx.fillRect(pl.x, pl.y, pl.w, pd);
      // 液态玻璃：顶面折射高光带
      var pk = String(pl.y);
      var pg = platCache[pk];
      if (!pg) {
        pg = platCache[pk] = ctx.createLinearGradient(0, pl.y, 0, pl.y + 34);
        pg.addColorStop(0, 'rgba(255,255,255,.16)'); pg.addColorStop(1, 'rgba(255,255,255,0)');
      }
      ctx.fillStyle = pg; ctx.fillRect(pl.x, pl.y, pl.w, 34);
      // 雨夜湿润反光：霓虹边光向下晕开，无硬边界
      var rk = String(pl.y) + '|' + tc.neon;
      var rg = reflCache[rk];
      if (!rg) {
        rg = reflCache[rk] = ctx.createLinearGradient(0, pl.y, 0, pl.y + 58);
        rg.addColorStop(0, tc.neon + '38');
        rg.addColorStop(0.32, tc.neon + '14');
        rg.addColorStop(1, tc.neon + '00');
      }
      ctx.fillStyle = rg; ctx.fillRect(pl.x, pl.y + 3, pl.w, 55);
      ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 1;
      for (var gx = pl.x; gx < pl.x + pl.w; gx += 60) { ctx.beginPath(); ctx.moveTo(gx, pl.y); ctx.lineTo(gx, pl.y + pd); ctx.stroke(); }
    }
    // 霓虹边光集中第二遍绘制：阴影状态整帧只切换一次，而非每平台一次
    ctx.fillStyle = tc.neon; ctx.shadowColor = tc.neon; ctx.shadowBlur = 18;
    for (var n2 = 0; n2 < State.platforms.length; n2++) {
      var pn = State.platforms[n2];
      if (pn.x + pn.w < cx - 40 || pn.x > cx + w + 40) continue;
      ctx.fillRect(pn.x, pn.y, pn.w, 3);
    }
    ctx.shadowBlur = 0;
    // 障碍
    for (var o = 0; o < State.obstacles.length; o++) drawObstacle(State.obstacles[o]);
    // 拾取
    for (var u = 0; u < State.pickups.length; u++) drawPickup(State.pickups[u]);
    // 终点门
    drawFinish();
    // 玩家
    drawPlayer();
    // 粒子
    for (var k = 0; k < State.particles.length; k++) {
      var pt = State.particles[k];
      var lf = clamp(pt.life / (pt.life0 || 1), 0, 1);
      if (pt.ring) {
        var rad = 6 + (1 - lf) * (pt.maxR || 58);
        ctx.globalAlpha = lf * 0.85;
        ctx.strokeStyle = pt.color; ctx.lineWidth = 2 + 4 * lf;
        ctx.shadowColor = pt.color; ctx.shadowBlur = 16;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2); ctx.stroke();
        ctx.shadowBlur = 0;
        continue;
      }
      if (pt.float) {
        ctx.globalAlpha = lf;
        ctx.fillStyle = pt.color; ctx.shadowColor = pt.color; ctx.shadowBlur = 12;
        var fsz = pt.size || 20;
        var fstr = floatFonts[fsz] || (floatFonts[fsz] = 'bold ' + fsz + 'px "Roboto","Inter","Segoe UI",Arial,sans-serif');
        ctx.font = fstr;
        ctx.fillText(pt.text, pt.x, pt.y);
        ctx.shadowBlur = 0;
        continue;
      }
      ctx.globalAlpha = clamp(pt.life * 2, 0, 1) * (pt.shard ? 0.72 : 1);
      ctx.fillStyle = pt.color;
      if (pt.shard) {
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(pt.rot);
        ctx.shadowColor = pt.color; ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.moveTo(-pt.size * 0.6, -pt.size * 0.3); ctx.lineTo(pt.size * 0.5, -pt.size * 0.55);
        ctx.lineTo(pt.size * 0.6, pt.size * 0.35); ctx.lineTo(-pt.size * 0.3, pt.size * 0.5); ctx.closePath(); ctx.fill();
        ctx.restore();
      } else ctx.fillRect(pt.x, pt.y, pt.sq || 4, pt.sq || 4);
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    ctx.restore();

    // 前景雨（屏幕空间）
    if (tc.rain && State.rain.length) {
      var slant = 3 + (State.speedK || 0) * 9;
      // 远景雨：细密偏冷；近景雨：更长更亮，仍各合成一次 path
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(100,181,246,.34)'; ctx.beginPath();
      for (var r = 0; r < State.rain.length; r++) {
        if (r % 5 === 0) continue;
        var rr = State.rain[r]; ctx.moveTo(rr.x, rr.y); ctx.lineTo(rr.x - slant, rr.y + rr.s);
      }
      ctx.stroke();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(144,202,249,.52)'; ctx.beginPath();
      for (var r2 = 0; r2 < State.rain.length; r2 += 5) {
        var rn = State.rain[r2]; ctx.moveTo(rn.x, rn.y); ctx.lineTo(rn.x - slant * 1.5, rn.y + rn.s * 1.7);
      }
      ctx.stroke(); }
    // 导航误导（第2关起，屏幕右上角闪现错误箭头 + 背景真路线线索）
    if (State.level >= 1 && Math.sin(State.t * 0.7) > 0.6) drawMislead();
    drawLiquidLenses();
    drawSpeedSense();
    drawMotionBlur();
    if (State.hurtFlash > 0) drawHurtFlash();
    if (State.pickFlash > 0) drawPickFlash();
    if (State.routeFx) drawRouteSwitch();
    if (State.death && (State.scene === 'dying' || State.scene === 'result')) drawDeathGlass(clamp(State.death.t / State.death.dur, 0, 1));
  }

  // ============ 运动动态模糊：主角清晰、背景拖影 + 速度线 ============
  var motionBuf = null, motionTick = 0;
  function drawMotionBlur() {
    var p = State.player;
    if (!p || State.scene !== 'play') return;
    var w = VIEW.w, h = VIEW.h;
    var sp = Math.abs(p.vx);
    var k = clamp((sp - 90) / 320, 0, 1) * (p.dashing ? 1.25 : 1);
    k = clamp(k, 0, 1);
    if (k < 0.04) return;
    // 低频抓帧：0.5× 分辨率快照，避免每帧全屏重采样
    motionTick++;
    if (!motionBuf) motionBuf = document.createElement('canvas');
    var bw = Math.ceil(w * 0.4), bh = Math.ceil(h * 0.4);
    if (motionBuf.width !== bw || motionBuf.height !== bh) { motionBuf.width = bw; motionBuf.height = bh; }
    if (motionTick % 2 === 1) {
      var mc = motionBuf.getContext('2d');
      mc.setTransform(1, 0, 0, 1, 0, 0);
      mc.clearRect(0, 0, bw, bh);
      mc.drawImage(el.canvas, 0, 0, bw, bh);
    }
    var dir = p.vx >= 0 ? -1 : 1;
    var dx = (6 + 20 * k) * dir;
    ctx.save();
    ctx.globalAlpha = 0.12 + 0.22 * k;
    ctx.drawImage(motionBuf, 0, 0, bw, bh, dx * 1.4, 0, w, h);
    ctx.restore();
    // 主角后方的方向性残影（在速度反方向叠半透明剪影）
    ctx.save();
    ctx.translate(State._sx || 0, State._sy || 0);
    ctx.scale(State.cam.zoom, State.cam.zoom);
    ctx.translate(-State.cam.x, -State.cam.y);
    for (var i = 2; i >= 1; i--) {
      ctx.save();
      ctx.globalAlpha = (0.07 + 0.12 * k) * (3 - i) / 2;
      ctx.translate(-p.vx * 0.020 * i, 0);
      drawPlayer();
      ctx.restore();
    }
    ctx.restore();
    // 重画一次主角，保证高速下主体始终清晰
    ctx.save();
    ctx.translate(State._sx || 0, State._sy || 0);
    ctx.scale(State.cam.zoom, State.cam.zoom);
    ctx.translate(-State.cam.x, -State.cam.y);
    drawPlayer();
    ctx.restore();
  }
  // 速度感：横向飞退的白色速度条 + 左右窄边流光，只随 speedK 变化
  var edgeGrad = null, edgeKey = '', rushGrad = null, rushW = 0;
  function drawSpeedSense() {
    var k = State.speedK || 0;
    if (k < 0.05 || State.scene !== 'play') { edgeKey = ''; return; }
    var w = VIEW.w, h = VIEW.h;
    var dir = (State.player && State.player.vx < 0) ? -1 : 1;   // 主角前进方向
    // 边缘流光：视场随速度张开的一圈冷光
    var ek = w + '|' + h;
    if (ek !== edgeKey) {
      edgeKey = ek;
      edgeGrad = ctx.createLinearGradient(0, 0, Math.max(36, w * 0.13), 0);
      edgeGrad.addColorStop(0, 'rgba(100,181,246,.26)');
      edgeGrad.addColorStop(0.55, 'rgba(100,181,246,.07)');
      edgeGrad.addColorStop(1, 'rgba(100,181,246,0)');
    }
    var ew = Math.max(36, w * 0.13);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.16 + 0.46 * k;
    ctx.fillStyle = edgeGrad; ctx.fillRect(0, 0, ew, h);
    ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1);
    ctx.fillStyle = edgeGrad; ctx.fillRect(0, 0, ew, h);
    ctx.restore();
    // 速度条：与前进方向相反地横向飞退，亮头在飞退方向，尾巴渐隐
    var L = Math.round(78 + 190 * k);
    if (!rushGrad || rushW !== L) {
      rushW = L;
      rushGrad = ctx.createLinearGradient(0, 0, L, 0);
      rushGrad.addColorStop(0, 'rgba(227,242,253,0)');
      rushGrad.addColorStop(0.18, 'rgba(227,242,253,.62)');
      rushGrad.addColorStop(0.42, 'rgba(255,255,255,.42)');
      rushGrad.addColorStop(1, 'rgba(227,242,253,0)');
    }
    var portrait = h > w;
    var yTop = h * (portrait ? 0.13 : 0.10);
    var yBot = h * (portrait ? 0.56 : 0.88);   // 竖屏避开底部控制坞
    var flow = State.t * (340 + 1080 * k) * -dir;
    var span = w + L + 140;
    for (var i = 0; i < 10; i++) {
      var xx = ((i * 149 + flow) % span + span) % span - L - 70;
      var yy = yTop + ((i * 0.6180339887) % 1) * (yBot - yTop);
      ctx.globalAlpha = (0.10 + 0.44 * k) * (0.58 + 0.42 * (i % 3 === 0 ? 1 : 0.55));
      ctx.save(); ctx.translate(xx, yy);
      if (dir < 0) { ctx.translate(L, 0); ctx.scale(-1, 1); }
      ctx.fillStyle = rushGrad; ctx.fillRect(0, 0, L, 1.4 + 2.1 * k);
      ctx.restore();
    }
    ctx.restore();
  }

  // 受击冲击：顿帧期间依然按真实时钟衰减，压暗四周 + 一次方向性光带
  function drawHurtFlash() {
    var w = VIEW.w, h = VIEW.h, a = State.hurtFlash, d = State.hitDir || -1;
    ctx.save();
    var vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.22, w / 2, h / 2, Math.max(w, h) * 0.72);
    vg.addColorStop(0, 'rgba(255,143,0,0)');
    vg.addColorStop(1, 'rgba(120,40,0,' + (0.50 * a).toFixed(3) + ')');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    if (a > 0.35) {
      ctx.globalCompositeOperation = 'screen';
      var edge = d > 0 ? 0 : w;
      var g = ctx.createLinearGradient(edge, 0, d > 0 ? w * 0.7 : w * 0.3, 0);
      g.addColorStop(0, 'rgba(255,213,79,' + (0.46 * a).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,193,7,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.10 * a).toFixed(3) + ')';
      ctx.fillRect(0, 0, w, 2); ctx.fillRect(0, h - 2, w, 2);
    }
    ctx.restore();
  }

  function drawPickFlash() {
    var w = VIEW.w, h = VIEW.h, a = State.pickFlash;
    var cx = State.pickFlashX || w * 0.5, cy = State.pickFlashY || h * 0.5;
    var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.32);
    g.addColorStop(0, 'rgba(100,181,246,' + (0.20 * a).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(100,181,246,0)');
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); ctx.restore();
  }

  // ============ 液态玻璃折射（低频重算 + 缓存合成） ============
  // 折射层约每 100ms 重算一次，主循环每帧只做一次整层贴图；
  // 采样缓冲降到 0.55× CSS 像素，避免高 DPR 手机上逐帧全屏抓图/重采样。
  var glassBuf = null, lensBuf = null, lensLayer = null, backLayer = null, lensLast = -1e9;
  // hue/sat：直接作用于透过玻璃的整片底部画面，而不是在画面上盖一层颜色
  var LENSES = [
    { u: 0.22, v: 0.70, rx: 0.30, ry: 0.14, phase: 0.0, strength: 9, hue: 4, sat: 1.12, bright: 1.05, edge: [100,181,246] },
    { u: 0.63, v: 0.28, rx: 0.25, ry: 0.11, phase: 2.1, strength: 9, hue: -6, sat: 1.10, bright: 1.04, edge: [255,193,7] },
    { u: 0.85, v: 0.80, rx: 0.27, ry: 0.15, phase: 4.3, strength: 5, hue: 8, sat: 1.12, bright: 1.05, edge: [255,213,79] }
  ];
  // 静态背光层：只在尺寸变化时重画，不再每 100ms 做 6 次全屏渐变
  function rebuildBacklight(w, h) {
    if (!backLayer) backLayer = document.createElement('canvas');
    if (backLayer.width === Math.ceil(w) && backLayer.height === Math.ceil(h)) return;
    backLayer.width = Math.ceil(w); backLayer.height = Math.ceil(h);
    var c = backLayer.getContext('2d');
    c.clearRect(0, 0, w, h);
    var bg1 = c.createLinearGradient(w * 0.2, 0, w * 0.7, h);
    bg1.addColorStop(0, 'rgba(255,255,255,0)'); bg1.addColorStop(0.5, 'rgba(227,242,253,.10)'); bg1.addColorStop(1, 'rgba(255,255,255,0)');
    var bg2 = c.createLinearGradient(0, h, w * 0.8, 0);
    bg2.addColorStop(0, 'rgba(100,181,246,.13)'); bg2.addColorStop(0.42, 'rgba(100,181,246,.03)'); bg2.addColorStop(1, 'rgba(100,181,246,0)');
    var bg3 = c.createLinearGradient(w, 0, w * 0.2, h);
    bg3.addColorStop(0, 'rgba(255,193,7,.12)'); bg3.addColorStop(0.46, 'rgba(255,193,7,.02)'); bg3.addColorStop(1, 'rgba(255,193,7,0)');
    var bg4 = c.createRadialGradient(w * 0.5, h * 0.9, 0, w * 0.5, h * 0.9, w * 0.6);
    bg4.addColorStop(0, 'rgba(255,193,7,.10)'); bg4.addColorStop(1, 'rgba(255,193,7,0)');
    var bgs = [bg1, bg2, bg3, bg4];
    for (var bi = 0; bi < bgs.length; bi++) { c.fillStyle = bgs[bi]; c.fillRect(0, 0, w, h); }
  }
  function glassPath(c, x, y, w2, h2, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w2 - r, y); c.quadraticCurveTo(x + w2, y, x + w2, y + r);
    c.lineTo(x + w2, y + h2 - r); c.quadraticCurveTo(x + w2, y + h2, x + w2 - r, y + h2);
    c.lineTo(x + r, y + h2); c.quadraticCurveTo(x, y + h2, x, y + h2 - r);
    c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }
  function rebuildLensLayer(w, h, dpr, side) {
    var sw = Math.max(1, Math.ceil(w * 0.55)), sh = Math.max(1, Math.ceil(h * 0.55));
    if (!glassBuf) glassBuf = document.createElement('canvas');
    if (glassBuf.width !== sw || glassBuf.height !== sh) { glassBuf.width = sw; glassBuf.height = sh; }
    var bc = glassBuf.getContext('2d');
    bc.setTransform(1, 0, 0, 1, 0, 0);
    bc.clearRect(0, 0, sw, sh);
    bc.drawImage(el.canvas, 0, 0, sw, sh);       // 半分辨率当前帧快照
    var ss = sw / w;
    if (!lensBuf) lensBuf = document.createElement('canvas');
    var lay = lensLayer.getContext('2d');
    lay.setTransform(1, 0, 0, 1, 0, 0);
    lay.clearRect(0, 0, w, h);
    // 背光静态层：一次贴图，不逐帧也不逐次重算全屏渐变
    rebuildBacklight(w, h);
    lay.drawImage(backLayer, 0, 0);
    var pad = 10;
    for (var i = 0; i < LENSES.length; i++) {
      var L = LENSES[i];
      // 液态透镜：轮廓随时间轻微起伏，不是一块固定玻璃板
      var breath = Math.sin(State.t * 0.42 + L.phase) * 0.07;
      var rx = Math.min(side * L.rx * (1 + breath), (w - 2 * pad) / 2);
      var ry = Math.min(side * L.ry * (1 - breath * 0.7), (h - 2 * pad) / 2);
      if (rx < 20 || ry < 14) continue;
      var lx = clamp(L.u * w + Math.sin(State.t * 0.23 + L.phase) * w * 0.026, rx + pad, w - rx - pad);
      var ly = clamp(L.v * h + Math.sin(State.t * 0.17 + L.phase * 1.7) * h * 0.062, ry + pad, h - ry - pad);
      var pw = 2 * rx, ph = 2 * ry;
      var bw = Math.ceil(pw), bhBuf = Math.ceil(ph);
      if (lensBuf.width !== bw || lensBuf.height !== bhBuf) { lensBuf.width = bw; lensBuf.height = bhBuf; }
      var lc = lensBuf.getContext('2d');
      lc.setTransform(1, 0, 0, 1, 0, 0);
      lc.clearRect(0, 0, bw, bhBuf);
      lc.save(); glassPath(lc, 1, 1, pw - 2, ph - 2, 9); lc.clip();
      // 滤镜施加在折射采样本身：透过玻璃看到的仍是完整底部画面，只是整束光被偏色
      lc.filter = 'hue-rotate(' + L.hue + 'deg) saturate(' + L.sat + ')';
      // 液态曲面：条带按高度做非线性放大，偏折相位随时间行进，像光在液体里流动
      var bands = 10, bh = ph / bands;
      for (var b2 = 0; b2 < bands; b2++) {
        var yy = b2 * bh, ny = (yy - ry) / ry;
        var bulge = Math.pow(Math.max(0, 1 - ny * ny), 1.35);
        var wave = Math.sin(ny * 2.9 + State.t * 1.0 + L.phase)
          + 0.42 * Math.sin(ny * 6.1 - State.t * 0.53 + L.phase * 2.1);
        var zoom = 1 + 0.095 * bulge + 0.016 * wave * bulge;
        var shift = wave * L.strength * (0.32 + bulge * 0.68);
        lc.drawImage(glassBuf,
          (lx - rx) * ss, (ly - ry + yy) * ss, pw * ss, bh * ss,
          -rx * zoom + shift + rx, yy, pw * zoom, bh + 0.8);
      }
      lc.filter = 'none';
      // 液面反光：一条随时间缓缓移动的柔和亮带（screen 叠加，不覆盖底部画面）
      lc.globalCompositeOperation = 'screen';
      var sweep = Math.sin(State.t * 0.32 + L.phase) * 0.5 + 0.5;
      var sg = lc.createLinearGradient(0, ph * (0.18 + sweep * 0.30), pw, ph * (0.82 - sweep * 0.30));
      sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.44, 'rgba(255,255,255,.075)');
      sg.addColorStop(0.56, 'rgba(255,255,255,.022)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      lc.fillStyle = sg; lc.fillRect(0, 0, pw, ph);
      lc.restore();
      // 椭圆羽化：软边液态块，边界像液体一样化开
      lc.save(); lc.globalCompositeOperation = 'destination-in';
      lc.translate(rx, ry); lc.scale(1, ry / rx);
      var mg = lc.createRadialGradient(0, 0, rx * 0.30, 0, 0, rx * 1.0);
      mg.addColorStop(0, 'rgba(0,0,0,1)'); mg.addColorStop(0.70, 'rgba(0,0,0,.96)');
      mg.addColorStop(0.90, 'rgba(0,0,0,.55)'); mg.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = mg; lc.fillRect(-rx, -rx, rx * 2, rx * 2);
      lc.restore();
      lay.save(); lay.globalAlpha = 0.50;   // 更透：折射层只轻度参与合成，底部画面仍清晰
      lay.drawImage(lensBuf, 0, 0, bw, bhBuf, lx - rx, ly - ry, pw, ph);
      lay.restore();
      // 玻璃板厚度：上缘细高光、左右极淡色散竖线
      lay.globalCompositeOperation = 'screen';
      lay.fillStyle = 'rgba(255,255,255,.12)';
      lay.fillRect(lx - rx * 0.84, ly - ry + 2, rx * 1.68, 1.2);
      var eg = L.edge;
      lay.fillStyle = 'rgba(' + eg[0] + ',' + eg[1] + ',' + eg[2] + ',.08)';
      lay.fillRect(lx - rx + 2, ly - ry * 0.72, 1.5, ry * 1.44);
      lay.fillRect(lx + rx - 4, ly - ry * 0.72, 1.5, ry * 1.44);
      lay.globalCompositeOperation = 'source-over';
    }
  }
  function drawLiquidLenses() {
    var w = VIEW.w, h = VIEW.h, dpr = VIEW.dpr, side = Math.min(w, h);
    if (!lensLayer) lensLayer = document.createElement('canvas');
    if (lensLayer.width !== Math.ceil(w) || lensLayer.height !== Math.ceil(h)) {
      lensLayer.width = Math.ceil(w); lensLayer.height = Math.ceil(h); lensLast = -1e9;
    }
    var now = performance.now();
    var live = State.scene === 'play' || State.scene === 'dying' || State.scene === 'dialogue';
    var period = live ? 200 : Infinity;   // 静态界面复用缓存，不重复抓帧与滤镜采样
    if (lensLast < 0 || now - lensLast >= period) { lensLast = now; rebuildLensLayer(w, h, dpr, side); }
    ctx.drawImage(lensLayer, 0, 0, lensLayer.width, lensLayer.height, 0, 0, w, h);
  }

  // 屏幕空间液态玻璃斜向反光（极淡，不遮挡玩法）
  // 死亡演出：玻璃碎裂涟漪 + 信号中断闪光
  function drawDeathGlass(t) {
    var w = VIEW.w, h = VIEW.h, d = State.death;
    var settle = State.scene === 'result';       // 结算浮出后收敛特效，避免与卡片文字抢视觉
    var sx = (d.x - State.cam.x) * State.cam.zoom, sy = (d.y - State.cam.y) * State.cam.zoom;
    ctx.save();
    var vg = ctx.createRadialGradient(sx, sy, 10, sx, sy, Math.max(w, h) * 0.85);
    vg.addColorStop(0, 'rgba(255,143,0,' + (0.10 * (1 - t * 0.5)).toFixed(3) + ')');
    vg.addColorStop(1, 'rgba(6,3,14,' + (0.62 * Math.min(1, t * 1.6)).toFixed(3) + ')');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'screen';
    for (var i = 0; i < 3; i++) {
      var k = clamp(t * 1.5 - i * 0.18, 0, 1);
      if (k <= 0) continue;
      var rad = 30 + k * Math.max(w, h) * (0.45 + i * 0.12);
      ctx.beginPath(); ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(' + (i === 1 ? '34,230,255' : '255,120,180') + ',' + (0.45 * (1 - k) * (settle ? 0.35 : 1)).toFixed(3) + ')';
      ctx.lineWidth = 2 + 10 * (1 - k); ctx.shadowColor = i === 1 ? '#64B5F6' : '#FFC107'; ctx.shadowBlur = 24;
      ctx.stroke();
      if (i === 1) {
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(100,181,246,' + (0.4 * (1 - k)).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(sx - 4, sy, rad, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,193,7,' + (0.4 * (1 - k)).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(sx + 4, sy, rad, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.shadowBlur = 0;
    if (t < 0.28) { ctx.fillStyle = 'rgba(255,255,255,' + (0.55 * (1 - t / 0.28)).toFixed(3) + ')'; ctx.fillRect(0, 0, w, h); }
    var g2 = ctx.createLinearGradient(0, h, w, 0);
    g2.addColorStop(clamp(t * 0.8, 0, 0.99), 'rgba(255,255,255,0)');
    g2.addColorStop(clamp(t * 0.8 + 0.02, 0, 1), 'rgba(255,248,225,.16)');
    g2.addColorStop(clamp(t * 0.8 + 0.10, 0, 1), 'rgba(255,255,255,0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    if (t > 0.18 && !settle) {
      var a = clamp((t - 0.18) * 3, 0, 1) * (1 - clamp((t - 0.8) * 2, 0, 1));
      ctx.globalAlpha = a; ctx.textAlign = 'center';
      ctx.fillStyle = '#FFE082'; ctx.shadowColor = '#FF8F00'; ctx.shadowBlur = 26;
      ctx.font = '900 ' + Math.round(clamp(7 * w / 100, 34, 72)) + 'px "Segoe UI","PingFang SC",sans-serif';
      ctx.fillText(T('canvas.lost'), w / 2, h * 0.42);
      ctx.font = '600 ' + Math.round(clamp(2.4 * w / 100, 13, 22)) + 'px "Segoe UI","PingFang SC",sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.shadowBlur = 0;
      ctx.fillText('PACKAGE LOST  /  ' + d.reason, w / 2, h * 0.42 + 42);
      ctx.globalAlpha = 1; ctx.textAlign = 'start';
    }
    ctx.restore();
  }

  // 天际线预渲染：整条远近楼群只在主题/尺寸变化时画一次，每帧只做两次贴图
  var skyBuf = [null, null], skyBufKey = '';
  function rebuildSkyline(tc) {
    var key = tc.neon + '|' + tc.neon2 + '|' + VIEW.w + '|' + VIEW.h;
    if (key === skyBufKey) return;
    skyBufKey = key;
    var BW = 160, N = Math.ceil(VIEW.w / BW) + 3, H = VIEW.h;
    for (var layer = 0; layer < 2; layer++) {
      var cv = skyBuf[layer];
      if (!cv) { cv = document.createElement('canvas'); skyBuf[layer] = cv; }
      cv.width = N * BW; cv.height = H;
      var c = cv.getContext('2d');
      c.clearRect(0, 0, cv.width, H);
      c.globalAlpha = layer === 0 ? 0.45 : 0.62;
      for (var b = 0; b < N; b++) {
        var bx = b * BW;
        var bh = 90 + ((b * 53) % 140);
        c.fillStyle = layer === 0 ? 'rgba(10,22,45,.9)' : 'rgba(13,71,161,.62)';
        c.fillRect(bx, H - bh - 120, 120, bh);
        c.fillStyle = layer === 0 ? 'rgba(100,181,246,.10)' : 'rgba(144,202,249,.16)';
        c.fillRect(bx, H - bh - 120, 120, 2);
        c.fillStyle = (b % 2 ? tc.neon : tc.neon2);
        for (var wy = 0; wy < bh - 20; wy += 26) for (var wx = 12; wx < 100; wx += 24)
          if (((b * 7 + wy + wx) % 5) < 2) { c.globalAlpha = 0.44; c.fillRect(bx + wx, H - bh - 120 + wy + 12, 8, 10); c.globalAlpha = layer === 0 ? 0.45 : 0.62; }
      }
    }
  }
  function drawParallax(cx, tc, f) {
    rebuildSkyline(tc);
    ctx.save();
    for (var layer = 0; layer < 2; layer++) {
      var par = layer === 0 ? 0.25 : 0.5;
      var o2 = cx * par;
      ctx.globalAlpha = 1;
      ctx.drawImage(skyBuf[layer], -(o2 % 160) - 160, 0);
    }
    ctx.restore();
  }

  function drawBackgroundProps(cx, cy, tc) {
    // 场景特征道具：天线/空调外机/广告牌/摄像头（简单图形点缀）
    ctx.save(); ctx.globalAlpha = 0.8;
    for (var b = 0; b < State.platforms.length; b += 2) {
      var pl = State.platforms[b];
      if (pl.x + pl.w < cx || pl.x > cx + VIEW.w) continue;
      var rx = pl.x + 40 + ((pl.w) % 120);
      ctx.fillStyle = tc.neon2; ctx.fillRect(rx, pl.y - 40, 3, 40);           // 天线
      ctx.fillStyle = tc.neon; ctx.fillRect(rx - 1, pl.y - 44, 5, 5);         // 天线灯
      ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(pl.x + pl.w - 40, pl.y - 18, 24, 18); // 空调外机
    }
    ctx.restore();
  }

  // 危险斜纹：滚动的警示带，让障碍物一眼看出"会伤人"
  function hazardStripes(x, y, w, h, off, alpha, col) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = col || 'rgba(255,143,0,.9)';
    var step = 16, o = off % step;
    for (var sx = x - h - o; sx < x + w + h; sx += step) {
      ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(sx + 8, y);
      ctx.lineTo(sx + 8 - h, y + h); ctx.lineTo(sx - h, y + h);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function dangerPulse(x) { return 0.45 + 0.55 * Math.sin(State.t * 7.5 + x * 0.035); }
  // 脉冲警示标：每个危险物上方浮动一个闪烁的三角警示，一眼可辨
  function dangerTag(cx, top, pu) {
    var bob = Math.sin(State.t * 3.4 + cx * 0.02) * 2;
    var y = top - 16 + bob;
    ctx.save();
    ctx.globalAlpha = 0.55 + 0.45 * pu;
    ctx.fillStyle = '#FF8F00'; ctx.shadowColor = '#FF8F00'; ctx.shadowBlur = 9 * pu;
    ctx.beginPath(); ctx.moveTo(cx, y - 8); ctx.lineTo(cx + 8, y + 5); ctx.lineTo(cx - 8, y + 5); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#3A2400'; ctx.fillRect(cx - 1, y - 4, 2, 5); ctx.fillRect(cx - 1, y + 2, 2, 2);
    ctx.restore();
  }

  function drawObstacle(o) {
    var tc = State.themeCfg;
    var pu = dangerPulse(o.x), scroll = State.t * 42;
    if (o.type === 'billboard') {
      ctx.fillStyle = 'rgba(10,10,20,.88)'; ctx.fillRect(o.x, o.y, o.w, o.h);
      // 两侧滚动警示斜纹
      hazardStripes(o.x + 2, o.y + 8, 6, o.h - 12, scroll, .85);
      hazardStripes(o.x + o.w - 8, o.y + 8, 6, o.h - 12, -scroll, .85);
      ctx.strokeStyle = 'rgba(255,143,0,' + (0.45 + 0.5 * pu).toFixed(2) + ')';
      ctx.lineWidth = 2; ctx.strokeRect(o.x - 1, o.y - 1, o.w + 2, o.h + 2);
      // 顶部警示灯 + 下缘危险辉光
      ctx.fillStyle = 'rgba(255,143,0,' + (0.35 + 0.65 * pu).toFixed(2) + ')';
      ctx.shadowColor = '#FF8F00'; ctx.shadowBlur = 10 * pu;
      ctx.fillRect(o.x - 4, o.y - 6, o.w + 8, 5); ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,143,0,' + (0.20 + 0.30 * pu).toFixed(2) + ')';
      ctx.fillRect(o.x - 6, o.y + o.h, o.w + 12, 3);
      ctx.fillStyle = tc.neon; ctx.font = 'bold 12px sans-serif';
      ctx.save(); ctx.translate(o.x + o.w / 2 + 6, o.y + 12); ctx.rotate(0); ctx.fillText('AD', 0, 0); ctx.restore();
      dangerTag(o.x + o.w / 2, o.y, pu);
    } else if (o.type === 'beam') {
      ctx.fillStyle = '#26334A'; ctx.fillRect(o.x, o.y - 6, o.w, 6);
      ctx.fillStyle = tc.neon2; ctx.fillRect(o.x, o.y, o.w, o.h);
      // 滚动红黑警示带 + 脉冲下缘 + 向下扫描红光
      hazardStripes(o.x, o.y, o.w, 8, scroll, .8);
      hazardStripes(o.x, o.y + o.h - 8, o.w, 8, -scroll, .8);
      ctx.fillStyle = 'rgba(255,143,0,' + (0.22 + 0.5 * pu).toFixed(2) + ')';
      ctx.fillRect(o.x - 3, o.y + o.h, o.w + 6, 3);
      var bg = ctx.createLinearGradient(0, o.y + o.h, 0, o.y + o.h + 60);
      bg.addColorStop(0, 'rgba(255,143,0,' + (0.16 + 0.18 * pu).toFixed(2) + ')');
      bg.addColorStop(1, 'rgba(255,143,0,0)');
      ctx.fillStyle = bg; ctx.fillRect(o.x, o.y + o.h, o.w, 60);
      var sy = o.y + o.h + ((State.t * 90) % 56);
      ctx.fillStyle = 'rgba(255,213,79,' + (0.35 * (1 - (sy - o.y - o.h) / 56)).toFixed(2) + ')';
      ctx.fillRect(o.x + 4, sy, o.w - 8, 2);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.2 + 0.5 * pu).toFixed(2) + ')';
      ctx.fillRect(o.x - 2, o.y - 8, 4, 5); ctx.fillRect(o.x + o.w - 2, o.y - 8, 4, 5);
      dangerTag(o.x + o.w / 2, o.y, pu);
    } else if (o.type === 'laser') {
      ctx.fillStyle = '#222'; ctx.fillRect(o.x - 2, o.y - 6, o.w + 4, 6); ctx.fillRect(o.x - 2, o.y + o.h, o.w + 4, 6);
      hazardStripes(o.x - 2, o.y - 6, o.w + 4, 5, scroll, 0.7);
      hazardStripes(o.x - 2, o.y + o.h + 1, o.w + 4, 5, -scroll, 0.7);
      if (o.on) {
        var jitter = Math.sin(State.t * 33 + o.x) * 1.6;
        ctx.fillStyle = 'rgba(255,143,0,.9)'; ctx.shadowColor = '#FF8F00'; ctx.shadowBlur = 20;
        ctx.fillRect(o.x + 3 + jitter, o.y, o.w - 6, o.h);
        ctx.fillStyle = 'rgba(255,248,225,.9)'; ctx.fillRect(o.x + o.w / 2 - 1, o.y, 2.5, o.h);
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,143,0,' + (0.4 + 0.4 * pu).toFixed(2) + ')';
        ctx.fillRect(o.x - 5, o.y - 3, o.w + 10, 3); ctx.fillRect(o.x - 5, o.y + o.h, o.w + 10, 3);
      } else {
        // 充能预警：关闭期也能看出"马上会打下来"
        var charge = (o.phase % (o.onT + o.offT)) / o.offT;
        ctx.fillStyle = 'rgba(255,143,0,' + (0.22 + 0.22 * pu).toFixed(2) + ')';
        ctx.fillRect(o.x + 4, o.y, o.w - 8, o.h);
        ctx.fillStyle = 'rgba(255,143,0,' + (0.35 + 0.4 * pu).toFixed(2) + ')';
        ctx.fillRect(o.x + 2, o.y + o.h - Math.min(o.h, 10 + charge * 90), o.w - 4, 3);
        for (var dsh = 0; dsh < 7; dsh++) {
          ctx.fillStyle = 'rgba(255,213,79,' + (0.2 + 0.3 * pu).toFixed(2) + ')';
          ctx.fillRect(o.x + o.w / 2 - 1, o.y + 8 + dsh * 18, 2, 8);
        }
      }
      ctx.fillStyle = 'rgba(255,143,0,' + (0.5 + 0.5 * pu).toFixed(2) + ')';
      ctx.shadowColor = '#FF8F00'; ctx.shadowBlur = 10 * pu;
      ctx.fillRect(o.x - 4, o.y - 8, o.w + 8, 4); ctx.shadowBlur = 0;
      dangerTag(o.x + o.w / 2, o.y, pu);
    } else if (o.type === 'drone') {
      // 向下扫描锥 + 中央红眼 + 旋翼转动
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      var cg = ctx.createLinearGradient(0, o.y + o.h, 0, o.y + o.h + 70);
      cg.addColorStop(0, 'rgba(255,143,0,' + (0.22 + 0.14 * pu).toFixed(2) + ')');
      cg.addColorStop(1, 'rgba(255,143,0,0)');
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.moveTo(o.x + 8, o.y + o.h); ctx.lineTo(o.x + o.w - 8, o.y + o.h);
      ctx.lineTo(o.x + o.w + 26, o.y + o.h + 70); ctx.lineTo(o.x - 26, o.y + o.h + 70);
      ctx.closePath(); ctx.fill(); ctx.restore();
      ctx.fillStyle = '#182A40'; ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.strokeStyle = 'rgba(255,143,0,' + (0.45 + 0.5 * pu).toFixed(2) + ')';
      ctx.lineWidth = 2; ctx.strokeRect(o.x, o.y, o.w, o.h);
      var rw = 5 + 7 * Math.abs(Math.sin(State.t * 22 + o.x));
      ctx.fillStyle = 'rgba(227,242,253,.55)';
      ctx.fillRect(o.x + 6 - rw / 2, o.y - 3, rw, 3);
      ctx.fillRect(o.x + o.w - 6 - rw / 2, o.y - 3, rw, 3);
      ctx.fillStyle = 'rgba(255,143,0,' + (0.5 + 0.5 * pu).toFixed(2) + ')';
      ctx.shadowColor = '#FF8F00'; ctx.shadowBlur = 12 * pu;
      ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y + o.h / 2, 3.5 + 1.5 * pu, 0, 7); ctx.fill();
      ctx.shadowBlur = 0;
      dangerTag(o.x + o.w / 2, o.y, pu);
      var sx2 = o.x - 20 + ((State.t * 110 + o.x) % (o.w + 40));
      ctx.fillStyle = 'rgba(255,213,79,.5)'; ctx.fillRect(sx2, o.y + o.h + 26, 14, 1.5);
    } else if (o.type === 'mover') {
      ctx.fillStyle = State.themeCfg.neon; ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fillRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8);
    }
  }

  function drawPickup(u) {
    if (u.taken) return;
    var y = u.y + Math.sin(State.t * 4 + u.x) * 4;
    if (u.type === 'battery') {
      ctx.fillStyle = '#64B5F6'; ctx.shadowColor = '#64B5F6'; ctx.shadowBlur = 12; ctx.fillRect(u.x, y, 16, 20); ctx.shadowBlur = 0;
      ctx.fillStyle = '#0a2'; ctx.fillRect(u.x + 4, y - 3, 8, 3);
    } else if (u.type === 'chip') {
      ctx.fillStyle = '#FFC107'; ctx.shadowColor = '#FFC107'; ctx.shadowBlur = 18; ctx.fillRect(u.x, y, 22, 16); ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff'; ctx.font = '9px sans-serif'; ctx.fillText('CHIP', u.x - 2, y + 11);
    }
  }

  function drawFinish() {
    var tc = State.themeCfg, fx = State.finishX, W = 30;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.10)'; ctx.fillRect(fx - 4, 110, W + 8, 340);
    ctx.shadowColor = tc.neon; ctx.shadowBlur = 32;
    ctx.fillStyle = tc.neon; ctx.globalAlpha = 0.9; ctx.fillRect(fx, 120, W, 320);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    // 棋盘格送达带
    for (var i = 0; i < 16; i++) {
      ctx.fillStyle = (i % 2 === 0) ? 'rgba(6,3,16,.85)' : 'rgba(255,255,255,.92)';
      ctx.fillRect(fx, 120 + i * 20, W / 2, 20);
      ctx.fillStyle = (i % 2 === 0) ? 'rgba(255,255,255,.92)' : 'rgba(6,3,16,.85)';
      ctx.fillRect(fx + W / 2, 120 + i * 20, W / 2, 20);
    }
    ctx.strokeStyle = tc.neon2; ctx.lineWidth = 2;
    ctx.strokeRect(fx - 3, 117, W + 6, 326);
    ctx.fillStyle = tc.neon2; ctx.font = 'bold 18px "Roboto","Inter","Segoe UI",Arial,sans-serif';
    ctx.fillText(T('canvas.finish'), fx - 8, 106);
    ctx.fillStyle = '#FFC107'; ctx.font = 'bold 14px "Roboto","Inter","Segoe UI",Arial,sans-serif';
    ctx.fillText('DELIVER', fx - 24, 86);
    ctx.restore();
  }

  function drawPlayer() {
    var p = State.player, tc = State.themeCfg, ph = 38;
    var bob = p.onGround ? Math.sin(p.bob * 12) * 2 : 0;
    var land = p.landT > 0 ? p.landT / 0.16 : 0;
    ctx.save();
    if (land > 0) {
      var sq = 1 - 0.13 * land;
      ctx.translate(p.x + p.w / 2, p.y + p.h);
      ctx.scale(1 / sq, sq);
      ctx.translate(-(p.x + p.w / 2), -(p.y + p.h));
    }
    if (State.scene === 'dying' && State.death) {
      var dk = clamp(State.death.t / 0.42, 0, 1);
      ctx.globalAlpha = 1 - dk;
      ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
      ctx.rotate(dk * 0.5); ctx.scale(1 + dk * 0.42, 1 - dk * 0.65);
      ctx.translate(-(p.x + p.w / 2), -(p.y + p.h / 2));
    }
    ctx.translate(p.x, p.y + bob);
    if (p.sliding) {
      // 专用低伏姿态：整个人沿碰撞体压到很低，横向拉长，看得清"趴下去"了
      var sh = p.h;   // 19px：站立 38px 的一半，人仍看得清
      var lk = clamp((p.slideLungeT || 0) / SLIDE_BURST, 0, 1);
      if (lk < 0.18) lk = 0.18;   // 贴地滑行段保留一点板尾余光
      var mom = p.momentum || 0;
      var fwd = p.slideDir || 1;
      // 前冲拖光：板尾拉出一条渐隐光带，身体与头盔顺势前探
      if (lk > 0) {
        ctx.save();
        ctx.globalAlpha = 0.55 * lk; ctx.fillStyle = tc.neon;
        var tailLen = 26 + 46 * lk + mom * 16;
        ctx.fillRect(fwd > 0 ? -tailLen : p.w, sh - 6, tailLen, 3);
        ctx.globalAlpha = 0.30 * lk; ctx.fillStyle = '#E3F2FD';
        ctx.fillRect(fwd > 0 ? -tailLen * 0.6 : p.w, sh - 2, tailLen * 0.6, 2);
        ctx.globalAlpha = 1;
        for (var fi = 0; fi < 3; fi++) {
          ctx.fillStyle = fi === 0 ? '#FFC107' : tc.neon2;
          ctx.globalAlpha = (0.7 - fi * 0.18) * lk;
          ctx.fillRect(fwd > 0 ? -12 - fi * 13 : p.w + 2 + fi * 13, sh - 1 - fi * 2, 8, 2);
        }
        ctx.restore();
      }
      var lean = 4 * lk * fwd;
      ctx.fillStyle = '#1B2C48'; ctx.fillRect(-10, sh - 7, p.w + 20, 7);
      ctx.fillStyle = tc.neon; ctx.fillRect(-8, sh - 4, p.w + 16, 2);
      // 贴地动能格：脚下三枚琥珀光块，蓄满即亮
      for (var mi = 0; mi < MOM_MAX; mi++) {
        ctx.fillStyle = mi < mom ? '#FFC107' : 'rgba(255,193,7,.16)';
        ctx.fillRect(2 + mi * 9, sh - 3, 6, 2);
      }
      ctx.fillStyle = '#3A2A12'; ctx.fillRect(5 + lean, 3, 22, 7);       // 压低且前探的身体
      ctx.fillStyle = tc.neon2; ctx.fillRect(25 + lean, 2, 10, 7);        // 头盔
      ctx.fillStyle = '#C79A3A'; ctx.fillRect(-6, 2, 13, 8);             // 包裹
      ctx.fillStyle = '#8A6A2A'; ctx.fillRect(-6, 5, 13, 2);
      ctx.fillStyle = 'rgba(255,255,255,.20)'; ctx.fillRect(-4, 0, p.w + 8, 2);
      if (p.dashing) { ctx.fillStyle = tc.neon; ctx.globalAlpha = 0.6; ctx.fillRect(-46, sh - 6, 46, 4); }
      if (p.hurtT > 0) { ctx.fillStyle = 'rgba(255,236,190,' + (0.55 * p.hurtT / 0.30).toFixed(3) + ')'; ctx.fillRect(-10, 0, p.w + 20, sh); }
      ctx.restore(); return;
    }
    // 站立姿态
    ctx.fillStyle = '#1B2C48'; ctx.fillRect(0, ph - 14, p.w, 12);
    ctx.fillStyle = tc.neon; ctx.fillRect(2, ph - 10, p.w - 4, 4);      // 引擎光带
    // 顺势状态：脚下三格全亮，提示地面加速仍在
    if (p.surge > 0) {
      ctx.fillStyle = '#FFD54F';
      for (var si = 0; si < MOM_MAX; si++) ctx.fillRect(2 + si * 9, ph - 6, 6, 2);
    }
    ctx.strokeStyle = 'rgba(255,193,7,.7)'; ctx.setLineDash([4, 4]);     // 胶带
    ctx.strokeRect(6, ph - 13, 12, 10); ctx.setLineDash([]);
    ctx.fillStyle = '#1B2C48'; ctx.fillRect(8, ph - 36, 20, 22);         // 骑手身体
    ctx.fillStyle = tc.neon2; ctx.fillRect(20, ph - 44, 12, 9);           // 头盔
    ctx.fillStyle = '#C79A3A'; ctx.fillRect(-4, ph - 30, 16, 16);         // 神秘包裹
    ctx.fillStyle = '#8A6A2A'; ctx.fillRect(-4, ph - 22, 16, 3);
    ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(2, ph - 34, p.w - 6, 3);
    if (p.dashing) { var ga = ctx.globalAlpha; ctx.fillStyle = tc.neon; ctx.globalAlpha = ga * 0.6; ctx.fillRect(-44, ph - 8, 44, 6); ctx.globalAlpha = ga; }
    if (p.hurtT > 0) { ctx.fillStyle = 'rgba(255,236,190,' + (0.55 * p.hurtT / 0.30).toFixed(3) + ')'; ctx.fillRect(-5, ph - 45, p.w + 8, 47); }
    ctx.restore();
  }

  function drawMislead() {
    // 导航误导：屏幕右上一个"假"箭头指向错误方向；背景中保留真路线微弱霓虹线索
    ctx.save();
    ctx.fillStyle = 'rgba(100,181,246,.15)'; ctx.font = 'bold 22px sans-serif';
    var txt = T('canvas.mislead');
    ctx.fillText(txt, VIEW.w - 220, 120);
    ctx.restore();
  }

  // ============ 路线重连：一次刻意设计的闪烁后，前方变成新路线 ============
  var ROUTE_TONE = { safe: '#64B5F6', fast: '#FFC107', hidden: '#FFD54F' };
  function drawRouteSwitch() {
    var f = State.routeFx;
    var t = (performance.now() - f.start) / 1000, dur = f.dur;
    if (t >= dur) {
      State.routeFx = null;
      $('game-root').classList.remove('route-sync');
      return;
    }
    var w = VIEW.w, h = VIEW.h, k = t / dur;
    var col = ROUTE_TONE[f.route] || '#64B5F6';
    ctx.save();
    // 两次对称的"信号重连"白闪：节奏明确，像是主动变道而非画面抖动
    var flash = Math.max(0, 1 - Math.abs(k - 0.20) / 0.10) * 0.52
      + Math.max(0, 1 - Math.abs(k - 0.60) / 0.10) * 0.34;
    if (flash > 0) { ctx.fillStyle = 'rgba(227,242,253,' + flash.toFixed(3) + ')'; ctx.fillRect(0, 0, w, h); }
    // 青/品红色散扫描带
    var by = (k * 1.5 - 0.25) * h;
    var bg = ctx.createLinearGradient(0, by - 46, 0, by + 46);
    bg.addColorStop(0, 'rgba(100,181,246,0)'); bg.addColorStop(0.42, 'rgba(100,181,246,.14)');
    bg.addColorStop(0.5, 'rgba(255,255,255,.30)'); bg.addColorStop(0.58, 'rgba(255,193,7,.14)');
    bg.addColorStop(1, 'rgba(255,193,7,0)');
    ctx.fillStyle = bg; ctx.fillRect(0, by - 46, w, 92);
    // 前方路线光带：旧色 → 一次闪断 → 新色，配箭头节点
    var gy = h / 2 + 24, x0 = w / 2 + 10, switched = k > 0.52;
    var lineCol = switched ? col : 'rgba(100,181,246,.85)';
    var a = switched ? (0.35 + 0.6 * (1 - Math.abs(k - 0.78) / 0.22)) : (0.5 + 0.35 * Math.sin(k * 22));
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.strokeStyle = lineCol; ctx.lineWidth = 3; ctx.shadowColor = lineCol; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.moveTo(x0, gy); ctx.lineTo(w + 20, gy); ctx.stroke();
    for (var q = 0; q < 5; q++) {
      var ax = x0 + 40 + q * 92 + (k * 130) % 46;
      if (ax > w) break;
      ctx.beginPath(); ctx.moveTo(ax - 8, gy - 7); ctx.lineTo(ax, gy); ctx.lineTo(ax - 8, gy + 7); ctx.stroke();
    }
    // 变道节点
    var nx = x0 + (w - x0) * clamp((k - 0.3) / 0.55, 0, 1);
    ctx.fillStyle = '#fff'; ctx.shadowBlur = 22;
    ctx.fillRect(nx - 3, gy - 5, 6, 10);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    // 「ROUTE SYNC」标记 + 进度线：把闪烁解释成有意的系统行为
    ctx.font = 'bold 12px "Roboto","Inter","Segoe UI",Arial,sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(227,242,253,.92)';
    ctx.fillText(T('canvas.sync'), w / 2, h / 2 - 52);
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(w / 2 - 62, h / 2 - 43, 124, 2);
    ctx.fillStyle = col; ctx.fillRect(w / 2 - 62, h / 2 - 43, 124 * k, 2);
    ctx.restore();
  }

  // ============ HUD 更新 ============
  // HUD 差分写入：值未变化就不碰 DOM，避免每帧触发文字重排与样式重算
  var hudLast = { time: '', warn: null, score: null, batteries: null, pkg: null, pkgTone: '' };
  function updatePkg() {
    var v = Math.round(State.pkg);
    if (v === hudLast.pkg) return;
    hudLast.pkg = v;
    el.pkgFill.style.width = v + '%';
    var tone = v >= 60 ? '#64B5F6' : v >= 30 ? '#FFC107' : '#FF8F00';
    if (tone !== hudLast.pkgTone) { hudLast.pkgTone = tone; el.pkgFill.style.background = tone; }
    el.pkgPct.textContent = v + '%';
  }
  function resetHudCache() {
    hudLast.time = ''; hudLast.warn = null; hudLast.score = null;
    hudLast.batteries = null; hudLast.pkg = null; hudLast.pkgTone = '';
  }
  function updateScore() {
    if (State.score !== hudLast.score) { hudLast.score = State.score; el.score.textContent = State.score; }
    if (State.batteries !== hudLast.batteries) { hudLast.batteries = State.batteries; el.battery.textContent = State.batteries; }
  }
  function updateHudLive() {
    var ts = fmtTime(State.timeLeft);
    if (ts !== hudLast.time) { hudLast.time = ts; el.timer.textContent = ts; }
    var warn = State.timeLeft <= 10;
    if (warn !== hudLast.warn) { hudLast.warn = warn; el.timer.classList.toggle('warn', warn); }
    updateScore();
  }

  var toastT = 0;
  function toast(msg) {
    el.toast.textContent = msg; el.toast.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { el.toast.classList.remove('show'); }, 2200);
  }

  // ============ 结算 / 失败 / 超时 ============
  function starsFor() {
    var s = 1;
    if (State.pkg >= 60) s = 2;
    if (State.pkg >= 60 && State.timeLeft > 15) s = 3;
    return s;
  }

  function deliverDone() {
    if (State.scene !== 'play') return;
    State.score += Math.round(State.pkg);
    // 送达后进度点移到下一单，回到开始界面可以接着跑下一单
    if (State.level < 3) promoteSave(State.level + 1); else clearSave();
    Poki.gameplayStop();
    Audio2.deliver();
    var stars = starsFor();
    // 送达剧情（若为最终关，剧情后进入结局）
    var talk = END_TALK[State.level];
    var isFinal = State.level >= 3;
    playDialog(talk, function () {
      if (isFinal) showEnding(); else showResult(stars, false);
    });
  }

  function failOrder(reason) {
    if (State.scene === 'dying' || State.scene === 'result') return;
    startDeathAnim(reason);
  }
  // 死亡动画：角色溶解成玻璃碎片，画面泛起液态涟漪，随后浮出半透明结算
  function startDeathAnim(reason) {
    var p = State.player;
    promoteSave(State.level);            // 本单已损毁：进度点回到本单起点
    State.scene = 'dying';
    State.death = {
      t: 0, dur: 1.45, start: performance.now(), reason: reason,
      x: p ? p.x + p.w / 2 : VIEW.w * 0.45,
      y: p ? p.y + p.h / 2 : VIEW.h * 0.55
    };
    Poki.gameplayStop(); Poki.gamePause(); Audio2.stopMusic(); Audio2.death();
    el.hud.classList.add('hidden');
    el.touch.classList.add('veil');
    hideAllOverlays();
    State.shake = 16;
    if (p) { shatter(State.death.x, State.death.y, State.themeCfg ? State.themeCfg.neon : '#FFC107'); spark(State.death.x, State.death.y, '#FFC107', 6); }
    Input.axis = 0;
    var knob = $('joy-knob'), base = $('joystick');
    if (knob) knob.style.transform = 'translate(0, 0)';
    if (base) base.classList.remove('active');
    ensureLoop();
  }
  function showFailResult(reason) {
    promoteSave(State.level);            // 失败后进度点回到本单起点，等同"重新配送"
    hideIsland(); stopTutorialIsland();
    State.scene = 'result';
    el.result.classList.add('glass-fail');
    State.resKind = 'fail'; State.resReason = reason; State.resStarsN = 0;
    renderResult();
    show(el.result);
  }

  function onTimeout() {
    if (State.scene !== 'play') return;
    if (!State.extended) { offerExtend(); return; }
    failOrder(T('reason.timeoutFull'));
  }
  function offerExtend() {
    promoteSave(State.level);            // 超时态回菜单时，继续入口指向本单重送
    State.scene = 'result'; Poki.gameplayStop(); Poki.gamePause(); Audio2.stopMusic(); el.hud.classList.add('hidden');
    el.result.classList.add('glass-fail');
    State.resKind = 'timeout';
    renderResult();
    show(el.result);
  }
  function resumePlay() {
    hideAllOverlays(); $('game-root').classList.remove('route-modal');
    el.hud.classList.remove('hidden'); el.touch.classList.remove('veil'); State.scene = 'play';
    islandNotify(T('island.resume'), T('island.resumeText'), 'go', 2.0, 'amber', false, 'go',
      String(Math.ceil(State.timeLeft)));
    Poki.gameResume(); Poki.gameplayStart(); Audio2.setMusic(State.themeCfg.music);
    ensureLoop();
  }

  function showResult(stars, isLast) {
    // 进度点已在送达时推进；此处只做界面切换，不再清掉「继续游戏」
    hideIsland(); stopTutorialIsland();
    State.scene = 'result'; el.hud.classList.add('hidden'); Audio2.stopMusic();
    el.result.classList.remove('glass-fail');   // 胜利界面用正常玻璃，不是失败态
    State.resKind = 'win'; State.resStarsN = stars;
    renderResult();
    show(el.result);
  }
  // 星级：三颗星独立点亮，130ms 错峰；失败/超时收成单枚符号
  var starTimers = [];
  function renderStars(n, sym, color) {
    for (var t = 0; t < starTimers.length; t++) clearTimeout(starTimers[t]);
    starTimers.length = 0;
    var svg = el.resStars;
    svg.classList.toggle('mark', n < 0);
    var gs = svg.querySelectorAll('.star');
    for (var i = 0; i < gs.length; i++) gs[i].classList.remove('on', 'flare', 'sym');
    var old = svg.querySelector('#res-sym');
    if (old) old.remove();
    if (n < 0) {
      var tx = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      tx.setAttribute('id', 'res-sym'); tx.setAttribute('x', '84'); tx.setAttribute('y', '47');
      tx.setAttribute('text-anchor', 'middle'); tx.setAttribute('font-size', '40');
      tx.setAttribute('font-weight', '700'); tx.setAttribute('fill', color || 'var(--amber)');
      tx.textContent = sym; svg.appendChild(tx);
      return;
    }
    // 关卡结束后的依次点亮：240ms 间隔，每颗带一次单向柔光脉冲，无回弹
    for (var k = 0; k < Math.min(3, Math.max(0, n)); k++) {
      (function (idx) {
        starTimers.push(setTimeout(function () {
          var g = svg.querySelector('.star[data-i="' + idx + '"]');
          if (!g) return;
          g.classList.add('on', 'flare');
          starTimers.push(setTimeout(function () { g.classList.remove('flare'); }, 540));
        }, 240 + idx * 240));
      })(k);
    }
  }
  // 结算统一渲染：切换语言时可原地刷新措辞
  function renderResult() {
    var kind = State.resKind || 'win', stars = State.resStarsN || 0;
    el.resBtns.innerHTML = '';
    if (kind === 'fail') {
      el.resTitle.textContent = T('fail.title');
      renderStars(-1, '✕', 'var(--danger)');
      el.resPkg.textContent = T('fail.reason') + State.resReason;
      el.resTime.textContent = T('fail.time'); el.resBat.textContent = '';
      el.resScore.textContent = T('fail.score');
      mkBtn(el.resBtns, T('fail.retry'), 'btn', function () { State.pkg = 100; dismissTo(function () { startLevel(State.level); }); });
      mkBtn(el.resBtns, T('fail.back'), 'btn ghost', function () { dismissTo(toMenu); });
    } else if (kind === 'timeout') {
      el.resTitle.textContent = T('timeout.title');
      renderStars(-1, '!', 'var(--amber)');
      el.resPkg.textContent = T('timeout.pkg'); el.resTime.textContent = T('timeout.time');
      el.resBat.textContent = ''; el.resScore.textContent = '';
      var btn = mkBtn(el.resBtns, T('timeout.ad'), 'btn mag', async function () {
        btn.disabled = true; btn.textContent = T('timeout.loading'); lgMarkDirty();
        var ok = await Poki.rewardedBreak();
        if (ok || !Poki.ok) { State.extended = true; State.timeLeft = 10; toast(T('timeout.boost')); dismissTo(resumePlay); }
        else { btn.disabled = false; btn.textContent = T('timeout.retry'); lgMarkDirty(); toast(T('timeout.adFail')); }
      });
      mkBtn(el.resBtns, T('timeout.giveup'), 'btn ghost', function () { dismissTo(function () { failOrder(T('reason.timeout')); }); });
    } else {
      el.resTitle.textContent = T(stars >= 3 ? 'win.perfect' : 'win.delivered');
      renderStars(stars, '', '');
      el.resPkg.textContent = T('win.pkg') + Math.round(State.pkg) + '%';
      el.resTime.textContent = T('win.time') + fmtTime(State.timeLeft);
      el.resBat.textContent = T('win.bat') + State.batteries + T('win.scoreNow') + State.score;
      el.resScore.textContent = stars >= 3 ? T('win.great') : State.pkg >= 60 ? T('win.ok') : T('win.rough');
      mkBtn(el.resBtns, T('win.next'), 'btn', async function () {
        Poki.gameEnd();
        await Poki.commercialBreak();
        dismissTo(function () { startLevel(State.level + 1); });
      });
      mkBtn(el.resBtns, T('win.back'), 'btn ghost', function () { dismissTo(toMenu); });
    }
  }
  function refreshResultText() {
    if (State.scene === 'route') renderRoutePanel();
    else if (State.resKind) renderResult();
  }

  function renderEndingChoices() {
    el.endingCard.innerHTML = '<h2>' + T('ending.title') + '</h2>'
      + '<p>' + T('ending.intro') + '</p>'
      + '<div class="end-cards">'
      + '<div class="choice" data-e="A"><b>' + T('ending.A') + '</b><span>' + T('ending.ADesc') + '</span></div>'
      + '<div class="choice" data-e="B"><b>' + T('ending.B') + '</b><span>' + T('ending.BDesc') + '</span></div>'
      + '<div class="choice" data-e="C"><b>' + T('ending.C') + '</b><span>' + T('ending.CDesc') + '</span></div>'
      + '</div>';
    Array.prototype.forEach.call(el.endingCard.querySelectorAll('.choice'), function (c) {
      c.addEventListener('click', function () { resolveEnding(c.getAttribute('data-e')); });
    });
  }
  function renderEndingCard(text) {
    var tag = State.endingTag || 'A';
    el.endingCard.innerHTML = '<h2>' + T('ending.' + tag + 'End') + '</h2>'
      + '<p style="margin:12px 0">' + text + '</p>'
      + '<p style="color:var(--amber)">' + T('ending.final') + State.score + '</p>'
      + '<div class="row-btns"><button class="btn" id="end-back">' + T('common.menu') + '</button></div>';
  }
  function refreshEndingText() {
    if (!State.endingTag) renderEndingChoices();
    else renderEndingCard(T('ending.' + State.endingTag + 'Text'));
    var back = $('end-back');
    if (back) back.onclick = function () { if (State.endingTag === 'C') State.loopC = true; dismissTo(toMenu); };
  }

  // ============ 结局 ============
  function showEnding() {
    clearSave();
    hideIsland();
    Poki.gameEnd(); Poki.gameplayStop(); Audio2.stopMusic();
    State.scene = 'ending';
    State.endingTag = null;
    renderEndingChoices();
    dismissTo(function () { show(el.ending); });
  }
  async function resolveEnding(tag) {
    Audio2.deliver();
    var text = T('ending.' + tag + 'Text');
    Poki.gameEnd();
    await Poki.commercialBreak();
    State.scene = 'ending';
    State.endingTag = tag;
    renderEndingCard(text);
    $('end-back').onclick = function () {
      if (tag === 'C') State.loopC = true;   // 循环结局：主菜单按钮变"新订单"
      dismissTo(toMenu);
    };
  }

  // ============ 菜单 / 界面切换 ============
  // 返回动画：先播收束动画，再执行目标动作；动画期间放手点击、不叠帧、不残留
  var dismissTimer = 0, dismissSeq = 0;
  function finishDismissNow() {
    if (dismissTimer) { clearTimeout(dismissTimer); dismissTimer = 0; }
    dismissSeq++;
    $('game-root').classList.remove('route-closing');
    hideAllOverlays();
  }
  function dismissTo(nextFn) {
    if (dismissTimer) finishDismissNow();   // 重复切换：收尾上一次，以最后一次为准
    var targets = [el.menu, el.help, el.pause, el.result, el.ending].filter(function (n) {
      return n && !n.classList.contains('hidden') && !n.classList.contains('leaving');
    });
    var routeOpen = island.routeMode && island.mode === 'full';
    if (!targets.length && !routeOpen) { hideAllOverlays(); if (nextFn) nextFn(); return; }
    for (var i = 0; i < targets.length; i++) targets[i].classList.add('leaving');
    var root = $('game-root');
    if (routeOpen) { root.classList.add('route-closing'); islandToExpanded(); }
    var seq = ++dismissSeq;
    dismissTimer = setTimeout(function () {
      if (seq !== dismissSeq) return;
      dismissTimer = 0;
      root.classList.remove('route-closing');
      hideAllOverlays();
      if (nextFn) nextFn();
    }, 470);
  }
  function hideAllOverlays() {
    [el.menu, el.help, el.pause, el.result, el.ending].forEach(function (n) {
      n.classList.add('hidden'); n.classList.remove('leaving');
    });
    $('game-root').classList.remove('route-modal', 'menu-open', 'route-closing');
    el.menu.classList.remove('app-open');
    hideStoryIsland(); clearRouteUnfold(); resetVeils();
    dialogQueue = null; introQueue = null;   // 重开时清掉未播完的剧情，避免岛手势被锁
    el.island.classList.remove('show', 'expanded', 'full', 'idle');
  }
  function show(n) {
    if (n === el.result && !(State.death && State.scene === 'result')) n.classList.remove('glass-fail');
    n.classList.remove('hidden');
  }

  function toMenu() {
    if (State.scene === 'play' || State.scene === 'pause' || State.scene === 'route') captureSave();
    // 从剧情/结算/结局返回时，若进度点已被清掉，补一个当前订单的起点快照
    if (!State.save && State.level >= 0 && State.level < 4) promoteSave(State.level);
    hideIsland();
    State.scene = 'menu'; Poki.gameplayStop(); Poki.gamePause(); Audio2.stopMusic(); if (State.loopId) { cancelAnimationFrame(State.loopId); State.loopId = 0; }
    el.hud.classList.add('hidden');
    hideAllOverlays(); show(el.menu);
    $('game-root').classList.add('menu-open');
    el.menu.classList.remove('app-open'); void el.menu.offsetWidth;
    el.menu.classList.add('app-open');
    var st = $('btn-start');
    if (State.loopC) { st.textContent = T('menu.newOrder'); st.classList.add('blink','mag'); }
    else { st.textContent = T('menu.start'); st.classList.remove('blink','mag'); }
    // 只要存在进行中的订单（含第一关教程期间/结束后），就可以接着玩
    $('btn-continue').classList.toggle('hidden', !readSave());
  }

  function mkBtn(parent, label, cls, fn) {
    var b = document.createElement('button'); b.className = cls; b.textContent = label;
    lgMarkDirty();
    b.addEventListener('click', function () { Audio2.ensure(); Audio2.ui(); fn(); });
    parent.appendChild(b); return b;
  }

  // ============ 路由选择（分叉）：控件落在全屏态灵动岛的详情区 ============
  var ROUTE_OPTS = [
    { id: 'safe',   cls: '',          label: 'route.safe',   desc: 'route.safeDesc',   icon: 'pkg' },
    { id: 'fast',   cls: 'fast',      label: 'route.fast',   desc: 'route.fastDesc',   icon: 'dash' },
    { id: 'hidden', cls: 'hidden-r',  label: 'route.hidden', desc: 'route.hiddenDesc', icon: 'chip' }
  ];
  function renderRouteDetail() {
    var sub = '<div class="dt-route-sub dt-in"><span>' + T('route.pkg') + '</span>'
      + '<span>' + T('route.time') + '</span>'
      + '<span class="route-time">' + T('route.left') + fmtTime(State.timeLeft) + '</span></div>';
    var bh = '';
    for (var i = 0; i < ROUTE_OPTS.length; i++) {
      var o = ROUTE_OPTS[i];
      bh += '<button class="rbtn ' + o.cls + '" data-route="' + o.id + '">'
        + '<span class="r-ico" data-pix="' + o.icon + '"></span>'
        + '<span class="r-txt"><b>' + T(o.label) + '</b><small>' + T(o.desc) + '</small></span></button>';
    }
    var px = State.player ? State.player.x : 0;
    var metrics = '<div class="dt-metrics dt-route-metrics dt-in">'
      + '<div class="dt-metric"><div class="dt-val">' + fmtTime(State.timeLeft) + '</div><div class="dt-lbl">' + T('island.timeLeft') + '</div></div>'
      + '<div class="dt-metric"><div class="dt-val">' + islandMetres(State.finishX - px) + '</div><div class="dt-lbl">' + T('island.toTarget') + '</div></div>'
      + '<div class="dt-metric"><div class="dt-val">' + Math.round(State.pkg) + '%</div><div class="dt-lbl">' + T('island.integrity') + '</div></div>'
      + '</div>';
    el.isDetail.innerHTML = sub + '<div class="route-btns dt-in">' + bh + '</div>' + metrics;
    var bs = el.isDetail.querySelectorAll('.rbtn');
    for (var j = 0; j < bs.length; j++) {
      var b = bs[j], id = b.getAttribute('data-route');
      var ico = b.querySelector('[data-pix]');
      if (ico) ico.innerHTML = pixSVG(ico.getAttribute('data-pix'), true);
      (function (rid) {
        b.addEventListener('click', function () { Audio2.ensure(); Audio2.ui(); chooseRoute(rid); });
      })(id);
    }
    lgMarkDirty(); lgUpdate();
    syncDetailHint();
  }
  function offerRoute(atX) {
    hideStoryIsland(); introQueue = null; dialogQueue = null;
    State.scene = 'route'; Poki.gamePause(); Poki.gameplayStop(); Audio2.stopMusic();
    el.hud.classList.add('hidden'); el.touch.classList.add('veil');
    // 分岔提示作为灵动岛的内容，直接由展开态撑成全屏态，不再外接卡片
    island.routeMode = true; hideIsland();
    islandShow({ tk: 'route.title', xk: 'route.islandText', icon: 'go', tag: 'order',
      tone: 'amber', num: '3', force: true, prio: true, locked: true, routePanel: true, detail: true });
    island.manual = true;
    el.island.classList.add('route-panel');
    $('game-root').classList.add('route-modal');
    renderRouteDetail();
    islandToFull();
    render();   // 模糊层背后保留最后一帧游戏画面
  }
  function clearRouteUnfold() {
    island.routeMode = false;
    el.island.classList.remove('route-panel');
  }
  function chooseRoute(route) {
    // 依据所选路线重建后半段：保留进度，以当前 x 为起点重建剩余世界
    var p = State.player; var keepScore = State.score, keepBat = State.batteries, keepPkg = State.pkg, keepT = State.timeLeft;
    var L = buildLevel(State.level, route);
    State.platforms = L.platforms; State.obstacles = L.obstacles; State.pickups = L.pickups; State.events = L.events;
    State.finishX = L.finishX; State.worldW = L.worldW; State.routeChosen = route;
    State.gaps = L.gaps; State.fallDmg = L.fallDmg; State.rescueY = L.rescueY;
    State.score = keepScore; State.batteries = keepBat; State.pkg = keepPkg; State.timeLeft = keepT;
    // 把玩家放到当前 x 附近最近平台上
    var onIt = null, land = null, bestD = Infinity;
    for (var i = 0; i < State.platforms.length; i++) {
      var pl = State.platforms[i]; if (pl.type === 'rescue' || pl.plat) continue;
      if (p.x >= pl.x && p.x + p.w <= pl.x + pl.w) { onIt = pl; break; }
      var dd = Math.max(0, Math.max(pl.x - p.x, p.x - (pl.x + pl.w)));
      if (dd < bestD) { bestD = dd; land = pl; }
    }
    land = onIt || land;
    if (land) {
      p.x = clamp(p.x, land.x + 20, Math.max(land.x + 20, land.x + land.w - p.w - 20));
      p.y = land.y - p.h;
    }
    p.vy = 0; p.vx = 0; p.spawnX = p.x; p.spawnY = p.y; p.invuln = 1.0;
    State.cam.x = p.x + p.w / 2 - VIEW.w / 2;
    State.cam.y = p.y + p.h / 2 - VIEW.h / 2;
    dismissTo(function () {
      clearRouteUnfold(); hideIsland(); island.manual = false;
      hideAllOverlays(); el.hud.classList.remove('hidden'); el.touch.classList.remove('veil'); State.scene = 'play';
      Poki.gameResume(); Poki.gameplayStart(); Audio2.setMusic(State.themeCfg.music);
      // 一次刻意设计的"路线重连"闪烁后，前方变成新路线
      State.routeFx = { start: performance.now(), dur: 0.66, route: route };
      $('game-root').classList.add('route-sync');
      Audio2.beep(720, 0.13, 'triangle', 0.10, 1440);
      islandNotify(T('route.sync'), T('route.syncText'), 'chip', 2.0,
        route === 'fast' ? 'mag' : route === 'hidden' ? 'amber' : '', false, 'chip', '3');
      ensureLoop();
    });
  }

  // ============ 暂停 ============
  function togglePause() {
    if (State.scene === 'play') {
      captureSave();
      State.scene = 'pause'; Poki.gamePause(); Poki.gameplayStop(); Audio2.stopMusic();
      hideAllOverlays(); show(el.pause);
    } else if (State.scene === 'pause') { resumePlay(); }
  }

  // ============ 绑定按钮 ============
  function bindUI() {
    $('btn-start').addEventListener('click', async function () {
      Audio2.ensure(); Audio2.ui();
      await Poki.init();           // 首次交互后初始化 SDK（若可用）
      clearSave();
      State.score = 0; State.batteries = 0; State.pkg = 100; State.loopC = false;
      dismissTo(function () { startLevel(0); });
    });
    $('btn-continue').addEventListener('click', async function () {
      Audio2.ensure(); await Poki.init();
      var s = readSave();
      dismissTo(function () {
        if (s) startLevel(s.level, s.route, s);
        else startLevel(0);
      });
    });
    $('btn-help').addEventListener('click', function () { Audio2.ui(); dismissTo(function () { show(el.help); }); });
    $('help-back').addEventListener('click', function () { Audio2.ui(); dismissTo(toMenu); });
    $('btn-sound').addEventListener('click', function () {
      Audio2.enabled = !Audio2.enabled; Audio2.ui();
      this.textContent = T(Audio2.enabled ? 'menu.soundOn' : 'menu.soundOff');
      if (!Audio2.enabled) { Audio2.stopMusic(); }
    });
    $('btn-full').addEventListener('click', function () {
      Audio2.ui();
      if (!document.fullscreenElement) { (document.documentElement.requestFullscreen || function () {}); try { document.documentElement.requestFullscreen(); } catch (e) {} }
      else { try { document.exitFullscreen(); } catch (e) {} }
    });
    $('pause-resume').addEventListener('click', function () { Audio2.ui(); dismissTo(resumePlay); });
    $('pause-restart').addEventListener('click', function () { Audio2.ui(); clearSave(); dismissTo(function () { startLevel(State.level); }); });
    $('pause-menu').addEventListener('click', function () { Audio2.ui(); dismissTo(toMenu); });
    $('pause-btn').addEventListener('click', function () { Audio2.ui(); togglePause(); });
    Array.prototype.forEach.call(document.querySelectorAll('.lang-switch button'), function (b) {
      b.addEventListener('click', function () { Audio2.ui(); setLang(b.getAttribute('data-lang')); });
    });
    el.pause.addEventListener('pointerdown', function (e) { if (e.target === el.pause) dismissTo(resumePlay); });
  }


  // ============ 液态玻璃：真实位移折射液面 + 克制强光 ============
  // 轮廓由控件自身 border/box-shadow 承担；不再叠加 SVG 描边，避免内部出现一圈多余的线
  var lgItems = [], lgDirty = true, lgCount = -1;
  function lgMarkDirty() { lgDirty = true; }
  function lgDecorate(el, withFlash) {
    if (!el || el.querySelector('.lg-flash')) return;
    var flash = null;
    if (withFlash) {
      flash = document.createElement('span'); flash.className = 'lg-flash'; el.appendChild(flash);
      el.addEventListener('pointerdown', function (e) {
        var r = el.getBoundingClientRect();
        flash.style.left = (e.clientX - r.left) + 'px';
        flash.style.top = (e.clientY - r.top) + 'px';
        flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
      });
    }
    lgItems.push({ el: el, flash: flash });
  }
  function lgScan(list) {
    // 文案刷新会用 textContent 覆盖按钮内容，这里把失效的点击强光层重建
    for (var z = lgItems.length - 1; z >= 0; z--)
      if (!lgItems[z].el.querySelector('.lg-flash')) lgItems.splice(z, 1);
    var btns = list || document.querySelectorAll('.btn,.rbtn');
    for (var j = 0; j < btns.length; j++) lgDecorate(btns[j], true);
  }
  function initLiquidGlass() {
    lgScan();
    // 静态玻璃不再周期性改动任何滤镜参数；仅在按钮数量变化或被显式标记时重建
    setInterval(lgUpdate, 1200);
  }
  function lgUpdate() {
    if (document.hidden) return;
    var all = document.querySelectorAll('.btn,.rbtn');
    if (!lgDirty && all.length === lgCount) return;
    lgDirty = false; lgCount = all.length;
    lgScan(all);
  }

  function boot() {
    try { var saved = localStorage.getItem('nc_lang'); if (saved === 'en') LANG = 'en'; } catch (e) {}
    resize(); bindTouch(); bindUI(); bindIslandGestures();
    var pn = document.querySelectorAll('[data-pix]');
    for (var pi = 0; pi < pn.length; pi++) pn[pi].innerHTML = pixSVG(pn[pi].getAttribute('data-pix'));
    State.themeCfg = THEMES.roof;
    if (isTouch()) el.touch.style.display = 'flex';
    applyLang();
    initLiquidGlass();
    Poki.init();
    // 进入即开跑：直接开始第一单，不再默认停在标题页
    State.score = 0; State.batteries = 0; State.pkg = 100; State.loopC = false;
    hideAllOverlays(); startLevel(0);
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Escape') togglePause();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
