// The look and the play of Ring Queenz, from the package (see README.md): its short names are the package's own.
import { createRoot, Fragment, jsx, jsxs, useEffect, useRef, useState } from '../shared/react.js';
import { NAMES, RANKS, advance, blank, landing, legal, lines, moves } from './rules.js';
import { PRIZE, corner } from './corner.js';
function re(e, t, n) {
	let r = [];
	return {
		state: advance(e, t, n, r),
		frames: r
	};
}
var ce = (e) => NAMES[e - 1];
var me = [
	`Pixel Pop`,
	`Sunny Knox`,
	`Roxy Rush`,
	`Jade Viper`,
	`Brick Cole`,
	`Big Mack`,
	`Kai Shen`,
	`Vault`
];
var he = [
	`pixel`,
	`sunny`,
	`roxy`,
	`jade`,
	`brick`,
	`mack`,
	`kai`,
	`vault`
];
var ge = (e) => Number.isInteger(e) && e >= 0 && e < me.length;
var _e = (e) => he[e] + `.png`;
var ve = (e) => e === 1 ? 0 : 1;
var ye = (e) => [e.hero, e.rival ?? ve(e.hero)];
var be = (e) => me.map((t, n) => e.stats[n] || 0);
var Se = [
	[0, `Newcomer`],
	[1, `Rookie`],
	[3, `Brawler`],
	[10, `Contender`],
	[20, `Headliner`],
	[40, `Ring Queen`]
];
var O = (e) => Se.filter(([t]) => e >= t).at(-1)[1];
var Oe = (e) => new URL(`assets/` + e, import.meta.url).href;
var ke = () => window.matchMedia(`(prefers-reduced-motion: reduce)`).matches;
function Ae(e) {
	try {
		return localStorage.getItem(`queenz-` + e);
	} catch {
		return null;
	}
}
function je(e, t) {
	try {
		localStorage.setItem(`queenz-` + e, String(t));
	} catch {}
}
var M;
var He;
var Ue;
var We = !1;
var Ge = !0;
var N;
var Ke;
var qe;
var Je;
var Ye;
var Xe;
var Ze;
var Qe = 0;
var $e = [];
var et = () => Ge && M && We && !document.hidden;
function tt() {
	return Ge = Ae(`mute`) !== `yes`, Ge;
}
async function nt(e) {
	let t = await fetch(Oe(e)).then((e) => e.arrayBuffer());
	return M.decodeAudioData(t);
}
async function rt() {
	let e = [];
	qe || (Ze = nt(`calls.mp3`).then((e) => {
		qe = e;
	}, () => {}), e.push(Ze)), Ke || e.push(nt(`bell.mp3`).then((e) => {
		Ke = e;
	})), N || e.push(nt(`triumph.mp3`).then((e) => {
		let t = M.createBufferSource();
		t.buffer = e, t.loop = !0, N = M.createGain(), N.gain.value = .27, t.connect(N), N.connect(He), t.start();
	})), await Promise.allSettled(e), qe && N && Ke || (Je = null);
}
function it() {
	if (Ge && !document.hidden) {
		We = !0;
		try {
			if (!M) {
				let e = window.AudioContext || window.webkitAudioContext;
				if (!e) return;
				M = new e(), He = M.createGain(), He.gain.value = .76, He.connect(M.destination), Ue = M.createBuffer(1, M.sampleRate, M.sampleRate);
				let t = Ue.getChannelData(0);
				for (let e = 0; e < t.length; e++) t[e] = Math.random() * 2 - 1;
			}
			M.resume().catch(() => {}), Je || (Je = rt().catch(() => {
				Je = null;
			}));
		} catch {}
	}
}
function at() {
	return Ge = !Ge, je(`mute`, Ge ? `no` : `yes`), Ge ? (it(), lt()) : M?.suspend().catch(() => {}), Ge;
}
function ot() {
	M?.suspend().catch(() => {});
}
function st() {
	document.hidden ? ot() : We && it();
}
function ct(e, t, n, r, i = 0, a = `sine`) {
	if (!et()) return;
	let o = M.currentTime + i, s = M.createGain();
	s.gain.setValueAtTime(1e-4, o), s.gain.exponentialRampToValueAtTime(r, o + .008), s.gain.exponentialRampToValueAtTime(1e-4, o + n);
	let c = a === `noise`, l = c ? M.createBufferSource() : M.createOscillator(), u = c ? M.createBiquadFilter() : l;
	c ? (l.buffer = Ue, u.type = `bandpass`, u.Q.value = .8, l.connect(u)) : l.type = a, u.frequency.setValueAtTime(e, o), u.frequency.exponentialRampToValueAtTime(t, o + n * .83), u.connect(s), s.connect(He), l.start(o), l.stop(o + n + .02);
}
function lt() {
	ct(780, 430, .095, .17);
}
var ut = [
	[
		.6,
		1,
		.83,
		840
	],
	[
		1.49,
		1,
		1.18,
		690
	],
	[
		.47,
		1.04,
		1.2,
		910
	],
	[
		.72,
		1,
		1,
		520
	],
	[
		1.2,
		1,
		.72,
		372
	],
	[
		.89,
		.86,
		1.1,
		282
	],
	[
		.72,
		1,
		1.3,
		616
	],
	[
		.96,
		.9,
		.88,
		234
	]
];
function dt(e, t, n, r = 1, i = 1 / 0) {
	let [a, o, s] = ut[e], c = o * r, l = Math.min(i, a / c), u = M.currentTime + t, d = u + l, f = M.createBufferSource(), p = M.createGain();
	return f.buffer = qe, f.playbackRate.value = c, p.gain.setValueAtTime(0, u), p.gain.linearRampToValueAtTime(s * n, u + .004), p.gain.setValueAtTime(s * n, d - Math.min(.06, l * .33)), p.gain.linearRampToValueAtTime(0, d), f.connect(p), p.connect(He), f.start(u, e * 1.6, l * c), {
		src: f,
		v: p
	};
}
function ft(e, t) {
	let n = Math.max(.07, t - .055);
	if (ct(1500, 430, n, .1, 0, `noise`), !ut[e]) return;
	let r = ut[e][3];
	ct(r, r * .34, .153, .23, n, `triangle`), ct(164, 59, .16, .19, n), et() && qe && dt(e, n - .04, .34, 1.14, .245);
}
function pt(e, t = 0, n = 1) {
	if (!et() || !ut[e]) return;
	let r = ++Qe, i = M.currentTime + t, a = () => {
		if (!et() || r !== Qe || !qe) return;
		let t = M.currentTime;
		for (let { src: e, v: n } of $e) {
			n.gain.cancelScheduledValues(t), n.gain.setTargetAtTime(0, t, .005);
			try {
				e.stop(t + .023);
			} catch {}
		}
		let a = Math.max(0, i - t);
		$e = [dt(e, a, n)], e === 2 && $e.push(dt(e, a + .136, .63 * n, 1.24));
	};
	qe ? a() : Ze?.then(a);
}
function mt() {
	ct(560, 4200, .35, .28, 0, `noise`), ct(2100, 280, .44, .31, .15, `noise`);
}
function ht(e = !1) {
	ct(350, 3100, .16, .48, 0, `noise`), ct(139, 38, .43, .72, .072), ct(3400, 240, .23, .65, .068, `noise`), ct(630, 82, .26, .33, .073, `triangle`), e && (ct(250, 35, .49, .55, .25), ct(2200, 140, .45, .48, .26, `noise`));
}
function gt(e) {
	if (!et()) return;
	try {
		Xe?.stop();
	} catch {}
	if (clearTimeout(Ye), N && N.gain.setTargetAtTime(e === `win` ? .1 : .24, M.currentTime, .04), Ye = setTimeout(() => N?.gain.setTargetAtTime(.27, M.currentTime, .5), e === `win` ? 3250 : 1100), !Ke) {
		ct(1320, 1300, .85, .32);
		return;
	}
	let t = M.createBufferSource();
	Xe = t, t.buffer = Ke;
	let n = M.createGain();
	n.gain.value = e === `loss` ? .36 : .75, t.connect(n), n.connect(He), e === `start` ? (t.start(0, 0, .33), n.gain.setTargetAtTime(0, M.currentTime + .22, .04)) : e === `draw` ? (n.gain.value = .42, t.start(0, 0, 1.3), n.gain.setTargetAtTime(0, M.currentTime + .83, .13)) : e === `hit` ? (n.gain.value = .31, t.start(0, 1.3, 1.25), n.gain.setTargetAtTime(0, M.currentTime + .64, .15)) : t.start();
}
function _t(e) {
	return e?.kind === `hit` ? e.result === 3 ? `Draw!` : e.result ? `K.O.!` : e.scorer ? e.cascade ? `Combo!` : e.scorer === e.p ? `Hit!` : `Counter!` : `Trade!` : ``;
}
var yt = (e) => new Promise((t) => setTimeout(t, e));
function bt({ finished: e, loading: t }) {
	let [n, r] = useState(0), [i, a] = useState(`opening`), o = useRef(!t), s = useRef(null);
	return o.current = !t, useEffect(() => {
		let t = !0, n, i = performance.now(), c = 0, l = !1, u = !1, d = ke(), f = (e) => {
			e.key === `Escape` && (l = !0);
		};
		document.addEventListener(`keydown`, f);
		let p = async (e) => {
			let t = new Image();
			t.src = Oe(e), await t.decode(), c++;
		}, m = setTimeout(() => {
			t && !u && a(`error`);
		}, 22e3), h = [
			...he.map((e) => e + `.png`),
			`belt.png`,
			`arena.png`
		];
		Promise.all(h.map(p)).catch(() => {
			t && a(`error`);
		});
		let g = s.current, _ = () => {
			l = !0;
		};
		g.addEventListener(`click`, _);
		async function v(s) {
			if (!t) return;
			let f = d || l ? 1 : Math.min(1, Math.max(0, (s - i - 65) / 2010)), p = 23 + Math.floor(c * 69 / h.length) + (o.current ? 8 : 0), g = Math.min(p, Math.floor(100 * (1 - (1 - f) ** 1.22)));
			if (r(g), g === 100) {
				if (u = !0, clearTimeout(m), await yt(d || l ? 0 : 205), !t) return;
				a(`leaving`), await yt(d ? 0 : 425), t && e();
			} else n = requestAnimationFrame(v);
		}
		return n = requestAnimationFrame(v), () => {
			t = !1, cancelAnimationFrame(n), clearTimeout(m), g.removeEventListener(`click`, _), document.removeEventListener(`keydown`, f);
		};
	}, []), jsxs(`div`, {
		ref: s,
		className: `intro ` + i,
		"aria-label": `P4P Games`,
		children: [jsxs(`div`, {
			className: `intro-core`,
			children: [
				jsxs(`svg`, {
					className: `brand`,
					width: `709`,
					height: `614`,
					preserveAspectRatio: `xMidYMid meet`,
					viewBox: `0 0 709 614`,
					role: `img`,
					"aria-label": `An original arcade experience. P4P Games`,
					children: [
						jsxs(`defs`, { children: [
							jsxs(`linearGradient`, {
								id: `peach`,
								x1: `0`,
								y1: `0`,
								x2: `.5`,
								y2: `1`,
								children: [
									jsx(`stop`, { stopColor: `#ffe7a0` }),
									jsx(`stop`, {
										offset: `.52`,
										stopColor: `#f3c36e`
									}),
									jsx(`stop`, {
										offset: `1`,
										stopColor: `#c08a58`
									})
								]
							}),
							jsxs(`linearGradient`, {
								id: `iris`,
								x2: `.33`,
								y2: `1`,
								children: [jsx(`stop`, { stopColor: `#f3ddff` }), jsx(`stop`, {
									offset: `1`,
									stopColor: `#b076e1`
								})]
							}),
							jsxs(`linearGradient`, {
								id: `logoFill`,
								x2: `.24`,
								y2: `1`,
								children: [jsx(`stop`, { stopColor: `#fffae4` }), jsx(`stop`, {
									offset: `1`,
									stopColor: `#ffefbd`
								})]
							}),
							jsxs(`linearGradient`, {
								id: `flash`,
								children: [
									jsx(`stop`, {
										stopColor: `#fff`,
										stopOpacity: `0`
									}),
									jsx(`stop`, {
										offset: `.55`,
										stopColor: `#fff`,
										stopOpacity: `.95`
									}),
									jsx(`stop`, {
										offset: `1`,
										stopColor: `#fff`,
										stopOpacity: `0`
									})
								]
							}),
							jsxs(`linearGradient`, {
								id: `loadTone`,
								children: [
									jsx(`stop`, { stopColor: `#ffe5a0` }),
									jsx(`stop`, {
										offset: `.29`,
										stopColor: `#f7be66`
									}),
									jsx(`stop`, {
										offset: `.65`,
										stopColor: `#e969db`
									}),
									jsx(`stop`, {
										offset: `1`,
										stopColor: `#86eaff`
									})
								]
							}),
							jsx(`path`, {
								id: `letterP`,
								fillRule: `evenodd`,
								d: `M196.5 352V210H255C288 210 305.5 226 305.5 253.5C305.5 282 287 298.5 255 298.5H225V352ZM225 234V274.5H253C268 274.5 275.5 267.5 275.5 254S268 234 253 234Z`
							}),
							jsxs(`g`, {
								id: `emblemP4P`,
								children: [
									jsx(`use`, { href: `#letterP` }),
									jsx(`path`, {
										fillRule: `evenodd`,
										d: `M361 352V323H303V299L364 210H387.5V299H405.5V323H387.5V352ZM361 251L328.5 299H361Z`
									}),
									jsx(`use`, {
										href: `#letterP`,
										x: `212.5`
									})
								]
							}),
							jsx(`mask`, {
								id: `logoCut`,
								children: jsx(`use`, {
									href: `#emblemP4P`,
									fill: `white`
								})
							})
						] }),
						jsx(`text`, {
							x: `354.5`,
							y: `20.5`,
							className: `byline`,
							textLength: `463`,
							lengthAdjust: `spacingAndGlyphs`,
							children: `AN ORIGINAL ARCADE EXPERIENCE`
						}),
						jsxs(`g`, {
							className: `rays`,
							children: [
								jsx(`path`, {
									fill: `url(#peach)`,
									d: `M298 99L317 90L335.5 140L316.5 149Z`
								}),
								jsx(`path`, {
									fill: `url(#iris)`,
									d: `M341 79L361 73.5L368.5 141L348 149Z`
								}),
								jsx(`path`, {
									fill: `url(#peach)`,
									d: `M385.5 93L406 92.5L403 146L382 147Z`
								})
							]
						}),
						jsxs(`g`, {
							className: `p4p`,
							transform: `translate(-2.5 0)`,
							children: [jsx(`use`, {
								href: `#emblemP4P`,
								fill: `url(#logoFill)`
							}), jsx(`g`, {
								mask: `url(#logoCut)`,
								children: jsx(`path`, {
									className: `sheen`,
									fill: `url(#flash)`,
									d: `M90 188H199L124 366H15Z`
								})
							})]
						}),
						jsx(`text`, {
							x: `362.5`,
							y: `430`,
							textLength: `209`,
							lengthAdjust: `spacingAndGlyphs`,
							className: `games-word`,
							children: `GAMES`
						}),
						jsx(`text`, {
							x: `71`,
							y: `508`,
							style: { textAnchor: `start` },
							textLength: `136`,
							lengthAdjust: `spacingAndGlyphs`,
							className: `start-word`,
							children: `STARTUP`
						}),
						jsxs(`text`, {
							x: `637`,
							y: `508`,
							style: { textAnchor: `end` },
							className: `pct`,
							children: [n, `%`]
						}),
						jsx(`rect`, {
							x: `72`,
							y: `531`,
							width: `565`,
							height: `21`,
							rx: `10.5`,
							fill: `#0c0815`,
							stroke: `#604c72`,
							strokeWidth: `1.8`
						}),
						jsx(`rect`, {
							x: `73`,
							y: `532`,
							width: Math.max(0, 563 * n / 100),
							height: `19`,
							rx: `9.5`,
							fill: `url(#loadTone)`,
							className: `loadbar`
						}),
						jsx(`text`, {
							x: `354.5`,
							y: `601`,
							textLength: `268`,
							lengthAdjust: `spacingAndGlyphs`,
							className: `setting`,
							children: i === `error` ? `LOADING PAUSED` : `SETTING THE STAGE`
						})
					]
				}),
				i === `error` && jsx(`button`, {
					className: `primary`,
					onClick: () => location.reload(),
					children: `Retry loading`
				}),
				jsx(`div`, {
					className: `sr`,
					role: `progressbar`,
					"aria-label": `Loading Ring Queenz`,
					"aria-valuenow": n,
					"aria-valuemin": 0,
					"aria-valuemax": 100
				})
			]
		}), jsx(`div`, {
			className: `studio`,
			children: `PLAY4PERKS`
		})]
	});
}
var xt = [
	[
		[124, 640],
		[765, 1528],
		[128, 614],
		[787, 1405]
	],
	[
		[139, 623],
		[736, 1462],
		[174, 646],
		[860, 1424]
	],
	[
		[98, 631],
		[780, 1529],
		[99, 619],
		[772, 1407]
	],
	[
		[126, 619],
		[773, 1528],
		[132, 588],
		[784, 1386]
	],
	[
		[54, 647],
		[747, 1541],
		[89, 635],
		[762, 1448]
	],
	[
		[34, 676],
		[757, 1533],
		[31, 691],
		[757, 1503]
	],
	[
		[121, 598],
		[772, 1525],
		[130, 592],
		[774, 1410]
	],
	[
		[8, 689],
		[723, 1539],
		[33, 694],
		[717, 1516]
	]
];
function St(e, t = `rest`) {
	let n = t === `strike` ? 1 : t === `guard` ? 2 : t === `victory` ? 3 : 0, r = xt[e], [i, a] = r[n], o = a - i;
	return {
		"--ratio": o / 512,
		"--idle": (r[0][1] - r[0][0]) / 512,
		"--sheet-width": 1536 / o * 100 + `%`,
		"--sheet-left": -i / o * 100 + `%`,
		"--sheet-top": n >= 2 ? `-100%` : `0%`
	};
}
var Ct = {
	down: jsx(`path`, {
		d: `M5 9L12 16L19 9`,
		strokeWidth: `3.5`
	}),
	friends: jsxs(Fragment, { children: [jsx(`circle`, {
		cx: `8`,
		cy: `8`,
		r: `3.5`
	}), jsx(`path`, { d: `M1 20v-1a7 6 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m1 3q5 0 5 6` })] }),
	plus: jsx(`path`, {
		d: `M5 12H19M12 5V19`,
		strokeWidth: `3.2`
	}),
	minus: jsx(`path`, {
		d: `M5 12H19`,
		strokeWidth: `3.2`
	}),
	promote: jsx(`path`, {
		d: `M4 18L12 12L20 18M4 11L12 5L20 11`,
		strokeWidth: `3.2`
	}),
	sound: jsxs(Fragment, { children: [jsx(`path`, {
		d: `M3 9H7L12 5V19L7 15H3Z`,
		fill: `currentColor`
	}), jsx(`path`, { d: `M16 8Q20 12 16 16M19 5Q26 12 19 19` })] }),
	mute: jsxs(Fragment, { children: [jsx(`path`, {
		d: `M3 9H7L12 5V19L7 15H3Z`,
		fill: `currentColor`
	}), jsx(`path`, { d: `M16 9L22 15M16 15L22 9` })] }),
	help: jsx(`path`, {
		d: `M7.8 8.2a4.25 4 0 1 1 6.6 3.4C12.45 13 12 13.4 12 15m0 4h.01`,
		strokeWidth: `3`
	}),
	close: jsx(`path`, { d: `M5 5L19 19M5 19L19 5` }),
	pause: jsx(`path`, {
		d: `M8 5V19M16 5V19`,
		strokeWidth: `4.5`
	}),
	check: jsx(`path`, {
		d: `M4.5 12L10 17.5 20 6`,
		strokeWidth: `3.2`
	}),
	bolt: jsx(`path`, {
		d: `M14 2L4 14H11L10 22L20 9H13Z`,
		fill: `currentColor`
	}),
	crown: jsx(`path`, {
		d: `M3 7L8 11L12 4L16 11L21 7L19 17H5ZM6 20H18`,
		fill: `currentColor`
	}),
	fire: jsx(`path`, {
		d: `M5 10Q3 12 4 16C5 21 10 23 15 21C21 19 22 12 18 8Q18 12 15 12C18 7 13 3 10 2Q12 6 8 9L7 13Z`,
		fill: `currentColor`
	}),
	cup: jsxs(Fragment, { children: [jsx(`path`, { d: `M7 3H17V9Q17 15 12 15T7 9ZM12 16V20M8 21H16` }), jsx(`path`, { d: `M7 5H3Q3 12 8 12M17 5H21Q21 12 16 12` })] }),
	spark: jsx(Fragment, { children: jsx(`path`, { d: `M9 17C9 14 5 14 5 9A7 7 0 1 1 19 9C19 14 15 14 15 17ZM10 21H14M12 16V12M10 10L12 12 14 10` }) }),
	glove: jsxs(Fragment, { children: [jsx(`path`, {
		fill: `currentColor`,
		d: `M6 15L3 10Q2 6 5 7L7 9V5Q7 2 11 2H16Q20 2 20 6V10Q20 12 18 15Z`
	}), jsx(`path`, {
		d: `M7 18H18V22H7Z`,
		fill: `currentColor`
	})] }),
	shield: jsx(Fragment, { children: jsx(`path`, { d: `M3 5Q9 5 12 2Q15 5 21 5V12Q20 18 12 22Q4 18 3 12ZM8 11L11 14L16 9` }) })
};
function F({ id: e }) {
	return jsx(`svg`, {
		"aria-hidden": `true`,
		viewBox: `0 0 24 24`,
		fill: `none`,
		stroke: `currentColor`,
		strokeLinecap: `round`,
		strokeLinejoin: `round`,
		strokeWidth: `2.1`,
		children: Ct[e]
	});
}
function wt({ played: e }) {
	return jsx(`button`, {
		className: `mark`,
		onClick: e,
		"aria-label": `Replay P4P intro`,
		children: `P4P`
	});
}
function Tt({ who: e }) {
	return jsx(`svg`, {
		viewBox: `0 0 32 32`,
		"aria-hidden": `true`,
		className: `emblem`,
		children: e === 0 ? jsx(`path`, { d: `M3 8H7V5H13V8H19V5H25V8H29V17H26V20H23V23H20V26H18V28H14V26H12V23H9V20H6V17H3Z` }) : jsx(`path`, { d: `M16 1L20 10.5L30.5 12L22.9 19L25 30L16 24.6L7 30L9.1 19L1.5 12L12 10.5Z` })
	});
}
function I({ who: e, style: t = {}, extra: n = `` }) {
	return jsx(`i`, {
		className: `chip p` + e + ` ` + n,
		style: t,
		children: jsx(Tt, { who: e })
	});
}
function Et() {
	return jsx(`img`, {
		className: `belt`,
		src: Oe(`belt.png`),
		width: `2172`,
		height: `724`,
		alt: `Ring Queenz`,
		draggable: !1
	});
}
function Dt() {
	let e = useRef();
	return useEffect(() => {
		let t = e.current, n = t?.getContext(`2d`);
		if (!n || ke()) return;
		let r, i = 0, a = () => {
			let e = Math.min(devicePixelRatio || 1, t.clientWidth > 820 ? .8 : 1.25);
			t.width = t.clientWidth * e, t.height = t.clientHeight * e, n.setTransform(e, 0, 0, e, 0, 0);
		};
		a();
		let o = Array.from({ length: 72 }, () => [
			Math.random(),
			Math.random(),
			.035 + Math.random() * .086,
			.6 + Math.random() * 1.7
		]), s = [];
		function c({ detail: e }) {
			for (let n = 0; n < (e.end ? 135 : 36); n++) {
				let r = Math.random(), i = e.end ? 4 : 2;
				s.push({
					x: t.clientWidth * (e.end ? n % 2 : .5),
					y: t.clientHeight * (e.end ? .65 : .28),
					v: e.end ? (n % 2 ? -1 : 1) * (20 + r * t.clientWidth * .88) : (r - .5) * 640,
					u: e.end ? -550 - Math.random() * t.clientHeight * .69 : -80 - Math.random() * 355,
					a: Math.random() * 6,
					s: i * (1 + Math.random()),
					life: e.end ? 2.7 : .75,
					color: [
						`#fff4aa`,
						`#ff4096`,
						`#ffbf35`,
						`#15e6ef`,
						`#ffefef`
					][n % 5]
				});
			}
		}
		function l(e) {
			if (r = requestAnimationFrame(l), e - i < (s.length ? 22 : 39)) return;
			let a = t.clientWidth, c = t.clientHeight, u = Math.min((e - i) / 1e3, .05);
			i = e, n.clearRect(0, 0, a, c);
			for (let [t, r, i, s] of o) {
				let o = (r + e * .001 * i) % 1;
				n.globalAlpha = Math.sin(o * Math.PI) * (.54 + .28 * Math.cos(e * .005 + r * 51)), n.fillStyle = t < .5 ? `#ff96cf` : `#ffde80`, n.beginPath(), n.arc(t * a + Math.cos(o * 6 + t * 14) * 17, (1 - o) * c, s, 0, Math.PI * 2), n.fill();
			}
			for (let e of s) e.x += e.v * u, e.y += e.u * u, e.u += 1080 * u, e.life -= u, e.a += 8 * u, n.save(), n.translate(e.x, e.y), n.rotate(e.a), n.fillStyle = e.color, n.globalAlpha = Math.min(1, Math.max(0, e.life * 2)), n.fillRect(-e.s / 2, -e.s, e.s * Math.cos(2 * e.a), e.s * 2), n.restore();
			s = s.filter((e) => e.life > 0 && e.y < c + 50);
		}
		return r = requestAnimationFrame(l), window.addEventListener(`resize`, a), window.addEventListener(`confetti`, c), () => {
			cancelAnimationFrame(r), window.removeEventListener(`resize`, a), window.removeEventListener(`confetti`, c);
		};
	}, []), jsx(`canvas`, {
		ref: e,
		"aria-hidden": `true`,
		className: `dust`
	});
}
function Ot(e = !1) {
	window.dispatchEvent(new CustomEvent(`confetti`, { detail: { end: e } }));
}
function kt({ id: e }) {
	return jsx(`span`, {
		style: St(e),
		className: `portrait art-` + e,
		"aria-hidden": `true`,
		children: jsx(`img`, {
			draggable: `false`,
			alt: ``,
			src: Oe(_e(e))
		})
	});
}
function At({ who: e, id: t, pose: n, home: r, chosen: i, pick: a }) {
	let o = t === 1 != (e === 1);
	return jsx(`div`, {
		style: St(t, n.split(` `)[0]),
		"aria-hidden": `true`,
		className: `boxer f` + e + ` art-` + t + ` ` + n + (r && i ? ` picked` : ``),
		onClick: r ? a : void 0,
		children: jsx(`div`, {
			className: `breath`,
			children: jsx(`div`, {
				className: o ? `facing mirrored` : `facing`,
				children: jsx(`div`, {
					className: `art`,
					children: jsx(`img`, {
						draggable: `false`,
						src: Oe(_e(t)),
						alt: me[t]
					})
				})
			})
		})
	});
}
function jt({ pair: e, frame: t, result: n = 0, home: r = !1, pick: i, cheer: a, callout: o }) {
	let [s, c] = useState(-1);
	useEffect(() => {
		if (ke()) return;
		let e, t, n = 1;
		function i() {
			n = 1 - n, c(n), t = setTimeout(() => c(-1), r ? 880 : 620), e = setTimeout(i, 4e3 + 1500 * Math.random());
		}
		return e = setTimeout(i, 5100), () => {
			clearTimeout(e), clearTimeout(t);
		};
	}, [r]);
	let l = t?.kind === `hit`, u = l ? t.scorer : 0, d = t?.kind === `cut` ? t.p : 0, f = (e) => {
		let t = e + 1;
		return n > 0 ? n === 3 ? `rest` : t === n ? `victory` : `guard` : l ? u === t ? `strike` : `guard recoil` : d ? d === t ? `strike lunge` : `guard weave` : a === e ? `victory` : s === e && !r ? `guard weave feint` : r && s === e ? `victory` : `rest`;
	};
	return jsxs(`div`, {
		className: `stage ` + (l ? `impact` : ``) + (r ? ` showcase` : ``),
		children: [
			jsx(`div`, { className: `beams` }),
			jsx(`div`, { className: `ropes` }),
			e.map((e, t) => jsx(At, {
				id: e,
				who: t,
				pose: f(t),
				home: r,
				chosen: a === t,
				pick: () => i(t)
			}, t + `:` + e)),
			r ? jsx(Et, {}) : l ? jsx(`b`, {
				className: `impact-word`,
				children: o
			}, t.idx + `:` + t.cascade) : d ? null : jsx(`b`, {
				className: `versus`,
				children: `VS`
			})
		]
	});
}
var Mt = (e) => e - 1;
function Nt({ bout: e, data: t, seat: n = 1, local: r = !1, duel: i = !1 }) {
	return jsx(`div`, {
		className: `versus-bar`,
		children: ye(e).map((e, a) => {
			let o = a + 1;
			return jsxs(`div`, {
				className: `corner p` + a,
				children: [jsx(I, { who: a }), jsxs(`div`, {
					className: `identity`,
					children: [jsx(`span`, { children: me[e] }), jsxs(`div`, {
						className: `score-lights`,
						children: [jsx(`b`, { children: r ? `P` + o : o === n ? `YOU` : i ? `P` + o : `AI` }), jsx(`div`, {
							className: `hits`,
							role: `img`,
							"aria-label": t.hits[o] + ` of 2 hits`,
							children: [1, 2].map((e) => jsx(`i`, { className: t.hits[o] >= e ? `scored` : `` }, e))
						})]
					})]
				})]
			}, a);
		})
	});
}
function Pt({ runs: e }) {
	if (!e.length) return null;
	let t = (e) => e % 7 * 100 + 50, n = (e) => (5 - Math.floor(e / 7)) * 100 + 50;
	return jsx(`svg`, {
		className: `trail`,
		viewBox: `0 0 700 600`,
		preserveAspectRatio: `none`,
		"aria-hidden": `true`,
		children: e.map(({ ids: e, p: r }, i) => jsx(`g`, {
			className: `p` + Mt(r),
			children: jsx(`line`, {
				x1: t(e[0]),
				y1: n(e[0]),
				x2: t(e[e.length - 1]),
				y2: n(e[e.length - 1]),
				pathLength: `1`
			})
		}, i))
	});
}
function Ft({ b: e, frame: t, lock: n, cut: r, play: i, notice: a, ending: o, seat: s = 1 }) {
	let [c, l] = useState(null), { hint: u } = e, { board: d, drop: f = [], runs: p = [] } = t || e, m = new Set(p.flatMap((e) => e.ids)), h = u != null && !n && r === u >= 7, g = (i) => {
		let a = d[i], o = i % 7, l = m.has(i), p = t?.kind === `drop` && t.idx === i, g = !n && (r ? i < 7 && a === s : landing(d, o) === i), _ = g && h && u % 7 === o, v = !n && !r && !h && e.last?.idx === i, y = g && (_ || c === o || r), ee = t?.kind === `cut` && t.idx === i;
		return jsxs(`div`, {
			className: `hole` + (l ? ` lit` : ``) + (_ ? ` tip` : ``) + (v ? ` recent` : ``) + (g && r ? ` rip` : ``) + (a ? ` full` : ``),
			children: [
				a > 0 && jsx(I, {
					who: Mt(a),
					style: {
						"--dy": -(f[i] || 0),
						"--fall": (f[i] ? Math.min(330, 105 + f[i] * 37) : 0) + `ms`
					},
					extra: (f[i] ? `falling ` : ``) + (l ? `land ` : ``) + (p ? `placed ` : ``)
				}, (f[i] ? t.id : `cell`) + `-` + i),
				y && !r && jsx(I, {
					who: s - 1,
					extra: `ghost`
				}),
				ee && jsx(I, {
					who: Mt(t.p),
					extra: `pulled`
				}),
				g && r && jsx(`span`, {
					className: `pull-icon`,
					children: jsx(F, { id: `bolt` })
				})
			]
		}, i);
	};
	return jsx(`div`, {
		className: `board ` + (p.length ? `landing` : ``) + (r ? ` cutting` : ``) + (o ? ` ended` : ``),
		role: `group`,
		"aria-label": `Ring board, seven columns by six rows`,
		onPointerLeave: () => l(null),
		children: jsxs(`div`, {
			className: `slots`,
			children: [
				Array.from({ length: 42 }, (e, t) => g((5 - Math.floor(t / 7)) * 7 + t % 7)),
				jsx(Pt, { runs: p }),
				jsx(`div`, {
					className: `targets`,
					children: Array.from({ length: 7 }, (t, o) => {
						let c = o + (r ? 7 : 0), u = legal(e, c, s), f = Array.from({ length: 6 }, (e, t) => d[t * 7 + o]).filter(Boolean), p = (r ? `Uppercut` : `Drop in`) + ` column ` + (o + 1), m = f.length ? f.map((e) => e === s ? `yours` : `theirs`).join(`, `) : `empty`;
						return jsx(`button`, {
							type: `button`,
							disabled: n,
							"aria-disabled": !u || n,
							"aria-label": p,
							title: p,
							"aria-description": `Bottom to top, ` + m,
							className: u && !n ? `valid` : ``,
							onPointerEnter: (e) => {
								e.pointerType === `mouse` && l(o);
							},
							onFocus: () => l(o),
							onBlur: () => l(null),
							onClick: () => {
								l(null), u ? i(c) : a(r ? `Pick your own bottom piece` : `Column full`);
							}
						}, o);
					})
				})
			]
		})
	});
}
function It() {
	return jsxs(Fragment, { children: [
		jsx(`h2`, { children: `How to fight` }),
		jsxs(`div`, {
			className: `example`,
			"aria-hidden": `true`,
			children: [
				jsx(I, { who: 0 }),
				jsx(I, { who: 0 }),
				jsx(I, { who: 0 }),
				jsx(I, { who: 0 })
			]
		}),
		jsx(`h3`, { children: `Line up four to land a hit` }),
		jsxs(`p`, { children: [
			`Tap a column to drop a piece. Match four of your color across, up or diagonally. First to `,
			jsx(`b`, { children: `two hits` }),
			` wins. ` + (corner.inApp ? `Each of the ten AI rivals you beat is ${PRIZE} free points for your weekly Play4Perks meter, once a week. Nothing is lost on a draw or defeat.` : `Nothing is lost on a draw or defeat.`)
		] }),
		jsx(`h3`, { children: `Play a friend` }),
		jsxs(`p`, { children: [
			`Choose your fighter, then tap `,
			jsx(`b`, { children: `Play a friend` }),
			`. Share a phone and pass it after each move. The heart plays first, then the star opens the rematch. Friendly matches carry no points and never affect your record. Each player has one Uppercut and no hints.`
		] }),
		jsx(`h3`, { children: `Face a tougher AI rival` }),
		jsxs(`p`, { children: [
			`Each win brings the next rival, from `,
			jsx(`b`, { children: `Rookie` }),
			` to `,
			jsx(`b`, { children: `Queen` }),
			` at level `,
			RANKS,
			`. Stronger rivals block earlier and plan more moves ahead. After a loss or a draw you face the same rival again. Both end your win streak.`
		] }),
		jsxs(`p`, { children: [
			`Want another rival? Tap `,
			jsx(`b`, { children: `+` }),
			` or `,
			jsx(`b`, { children: `−` }),
			` before the match. ` + (corner.inApp ? `All ten can be won again from Monday.` : `Your progress carries over when you change fighters.`)
		] }),
		jsx(`h3`, { children: `Go for a knockout` }),
		jsx(`p`, { children: `Make five or more in a row, or two lines together, for an instant KO. A scoring line clears and the pieces above fall. Any new line scores for its owner, even on the other fighter’s turn.` }),
		jsx(`h3`, { children: `Throw an Uppercut` }),
		jsxs(`p`, { children: [
			`Once per match, tap `,
			jsx(`b`, { children: `Uppercut` }),
			` and choose one of your bottom pieces. It pops out and its column drops. This uses your turn. Tap again to cancel before choosing.`
		] }),
		jsx(`h3`, { children: `Use your corner` }),
		jsx(`p`, { children: `One hint per match highlights a suggested move. You can still play a different one. The white ring marks the latest drop. Both fighters have the same abilities. Who begins is drawn for each match.` }),
		jsx(`h3`, { children: `Beat the bell` }),
		jsx(`p`, { children: `On a full board the fighter with more hits wins. Ties are draws. If both fighters hit the knockout target on the same clear, it’s a draw.` }),
		jsx(`p`, {
			className: `tip`,
			children: `Keyboard players can press 1–7 to play, U for Uppercut, H for a hint and Escape to pause.`
		})
	] });
}
function Rt({ s: e }) {
	let i = Se.find(([t]) => t > e.wins);
	return jsxs(Fragment, { children: [
		jsx(`h2`, { children: `Your record` }),
		jsxs(`section`, {
			className: `recordhead`,
			children: [
				jsx(F, { id: `crown` }),
				jsx(`strong`, { children: O(e.wins) }),
				jsx(`span`, { children: i ? i[1] + ` in ` + (i[0] - e.wins) + (i[0] - e.wins === 1 ? ` win` : ` wins`) : `Top belt earned` })
			]
		}),
		jsx(`div`, {
			className: `counts`,
			children: [
				[e.beaten.length * PRIZE, corner.inApp ? `This week` : `Points`],
				[e.wins, `Wins`],
				[e.losses, `Losses`],
				[e.draws, `Draws`],
				[e.streak, `Streak`],
				[e.best, `Best streak`]
			].map(([e, t]) => jsxs(`div`, { children: [jsx(`b`, { children: e }), t] }, t))
		}),
		jsxs(`h3`, { children: [
			corner.inApp ? `Rivals beaten this week · ` : `Rivals beaten · `,
			e.beaten.length,
			` / `,
			RANKS
		] }),
		jsx(`p`, { children: e.beaten.length === RANKS ? corner.inApp ? `All ten beaten! They come back on Monday.` : `All ten beaten!` : `Next: ` + ce(corner.next(e.beaten)) + `.` + (corner.inApp ? ` ${PRIZE} free points for each rival, once a week.` : ``) }),
		jsx(`div`, {
			className: `bars`,
			children: be(e).map((e, t) => jsxs(`div`, { children: [
				jsx(I, { who: t % 2 }),
				jsx(`span`, { children: me[t] }),
				jsxs(`strong`, { children: [
					e,
					` `,
					e === 1 ? `win` : `wins`
				] })
			] }, t))
		}),
		e.history.length > 0 && jsxs(Fragment, { children: [jsx(`h3`, { children: `Recent matches` }), e.history.map((e, t) => jsxs(`div`, {
			className: `match`,
			children: [jsxs(`span`, { children: [
				me[e.hero],
				` · `,
				ce(e.rank),
				jsx(`small`, { children: e.finish })
			] }), jsx(`strong`, { children: [
				``,
				`Win`,
				`Loss`,
				`Draw`
			][e.result] })]
		}, t))] }),
		jsxs(`p`, {
			className: `tip`,
			children: corner.inApp ? `Your record is saved on this device. Free points are saved to Play4Perks.` : `Saved on this device.`
		})
	] });
}
function zt({ type: e, close: t, open: n, s: r, forfeit: i, retry: a }) {
	let o = useRef(), s = e === `error`;
	return useEffect(() => {
		let e = o.current;
		return e && !e.open && e.showModal(), e && (e.scrollTop = 0), () => {
			e?.open && e.close();
		};
	}, [e]), jsx(`dialog`, {
		ref: o,
		className: `modal`,
		"aria-label": e === `help` ? `How to fight` : e === `record` ? `Your record` : `Match options`,
		onCancel: (e) => {
			e.preventDefault(), s || t();
		},
		onClick: (e) => {
			e.target === o.current && !s && t();
		},
		children: jsxs(`div`, {
			className: `inner`,
			children: [
				!s && jsx(`button`, {
					className: `round close`,
					onClick: t,
					"aria-label": `Close`,
					children: jsx(F, { id: `close` })
				}),
				e === `help` ? jsx(It, {}) : e === `record` ? jsx(Rt, { s: r }) : e === `pause` ? jsxs(Fragment, { children: [
					jsx(`h2`, { children: `Time out` }),
					jsx(`p`, { children: `First to two hits wins. Your next move is waiting.` }),
					jsx(`button`, {
						className: `major`,
						onClick: t,
						children: `Resume`
					}),
					jsx(`button`, {
						className: `flat`,
						onClick: () => n(`help`),
						children: `How to fight`
					}),
					jsx(`button`, {
						className: `flat`,
						onClick: () => n(`record`),
						children: `Your record`
					}),
					jsx(`button`, {
						className: `minor`,
						onClick: () => n(`confirm`),
						children: `Leave match`
					})
				] }) : e === `confirm` ? jsxs(Fragment, { children: [
					jsx(`h2`, { children: `Leave the ring?` }),
					jsx(`p`, { children: `Leaving counts as a loss and ends your streak. You keep the points you won.` }),
					jsx(`button`, {
						className: `major`,
						onClick: t,
						children: `Keep playing`
					}),
					jsx(`button`, {
						className: `flat`,
						onClick: i,
						children: `Forfeit match`
					})
				] }) : jsxs(Fragment, { children: [
					jsx(`h2`, { children: `Match paused` }),
					jsx(`p`, { children: `We couldn’t reach Play4Perks. Check your internet and try again.` }),
					jsx(`button`, {
						className: `major`,
						onClick: a,
						children: `Try again`
					})
				] }),
				[`help`, `record`].includes(e) && jsx(`button`, {
					className: `major`,
					onClick: t,
					children: `Got it`
				})
			]
		})
	});
}
function Ut(e, t = null, n = 1) {
	return {
		round: n,
		bout: {
			...blank(),
			hero: e,
			rival: t
		},
		turn: t == null ? 0 : n % 2 ? 1 : 2,
		again: 0,
		closed: !1
	};
}
var Wt = (e) => e.bout.rival != null;
function Gt(e, t, n) {
	if (e.closed || ![1, 2].includes(n)) return null;
	let r = e.bout;
	if (t.action === `leave`) {
		let t = Wt(e) && !r.result ? {
			...r,
			result: 3 - n,
			finish: `Left the ring`
		} : r;
		return {
			...e,
			bout: t,
			closed: !0,
			turn: 0,
			again: 0
		};
	}
	if (!Wt(e)) return t.action !== `join` || n !== 2 || !ge(t.hero) ? null : Ut(r.hero, t.hero);
	if (t.action === `again` && r.result && !(e.again & n)) return (e.again | n) === 3 ? Ut(r.hero, r.rival, e.round + 1) : {
		...e,
		again: e.again | n
	};
	if (t.action !== `move` || n !== e.turn || !legal(r, t.m, n)) return null;
	let i = advance(r, t.m, n);
	return {
		...e,
		bout: i,
		turn: i.result ? 0 : 3 - n
	};
}
var Kt = (e) => new Promise((t) => setTimeout(t, e));
function Yt({ title: e, close: t, children: n, variant: r = `` }) {
	let i = useRef(null);
	return useEffect(() => {
		i.current.open || i.current.showModal();
	}, []), jsx(`dialog`, {
		className: `modal ` + r,
		"aria-label": e,
		ref: i,
		onClick: (e) => {
			e.target === i.current && t();
		},
		onCancel: (e) => {
			e.preventDefault(), t();
		},
		children: jsxs(`div`, {
			className: `inner`,
			children: [
				jsx(`button`, {
					className: `round close`,
					"aria-label": `Close`,
					onClick: t,
					children: jsx(F, { id: `close` })
				}),
				jsx(`h2`, { children: e }),
				n
			]
		})
	});
}
function Xt({ label: e, chosen: t, pick: n, close: r }) {
	return jsx(Yt, {
		title: e,
		close: r,
		variant: `roster`,
		children: jsx(`div`, {
			className: `lineup`,
			children: me.map((e, r) => jsxs(`button`, {
				"aria-pressed": r === t,
				className: `facecard art-` + r,
				onClick: () => n(r),
				children: [
					jsx(kt, { id: r }),
					jsx(`span`, { children: e }),
					r === t && jsx(`i`, {
						className: `checked`,
						children: jsx(F, { id: `check` })
					})
				]
			}, r))
		})
	});
}
function Zt({ pair: e, enter: t, close: n }) {
	let [r, i] = useState(e), [a, o] = useState(-1);
	function s(e) {
		it(), pt(e);
		let t = r.slice();
		t[1 - a] === e && (t[1 - a] = t[a]), t[a] = e, i(t), o(-1);
	}
	let c = (e, t) => jsxs(`button`, {
		className: `room-pick`,
		onClick: () => o(e),
		children: [
			jsx(kt, { id: r[e] }),
			jsxs(`span`, { children: [t, jsx(`b`, { children: me[r[e]] })] }),
			jsx(F, { id: `down` })
		]
	});
	return a >= 0 ? jsx(Xt, {
		label: a ? `Player 2` : `Player 1`,
		chosen: r[a],
		close: () => o(-1),
		pick: s
	}) : jsxs(Yt, {
		title: `Play a friend`,
		close: n,
		children: [
			jsx(`p`, { children: `Two players on this device. Pass it after each move. A friendly match gives no points.` }),
			c(0, `Player 1`),
			c(1, `Player 2`),
			jsx(`button`, {
				className: `major`,
				onClick: () => {
					it(), lt(), t({
						...Ut(...r),
						local: !0,
						seat: 1,
						v: 0
					});
				},
				children: `Start the match`
			})
		]
	});
}
function Qt({ first: e, audio: t, music: n, exit: r }) {
	let [i, a] = useState(e), [o, s] = useState(null), [c, l] = useState(!1), [u, d] = useState(!1), [f, p] = useState(``), [g, v] = useState(``), [y, b] = useState(!1), x = useRef(e), S = useRef(!0), ne = useRef(!1), ie = useRef(), ae = useRef(0), { bout: T, local: oe, closed: E } = i, ce = ye(T), le = !Wt(i), ue = !!T.result, D = oe ? i.turn || 1 : i.seat, de = !le && !ue && !E && i.turn === D, fe = !de || c || !!g, pe = (e) => {
		clearTimeout(ie.current), p(e), ie.current = setTimeout(() => p(``), 1750);
	}, he = () => {
		r();
	};
	function ge() {
		ue || E ? he() : v(`exit`);
	}
	async function _e(e) {
		if (!S.current || e.v <= x.current.v) return;
		let t = x.current;
		x.current = e, d(!1), p(``), l(!0), ne.current = !0;
		let n = e.bout;
		if ((t.round !== e.round || !Wt(t) && Wt(e)) && (b(!1), gt(`start`), v(``)), n.count === t.bout.count + 1 && t.round === e.round && n.last && Wt(t) && !t.bout.result) {
			let { last: e } = n, r = e.col + (e.cut ? 7 : 0);
			if (legal(t.bout, r, e.p)) for (let i of re(t.bout, r, e.p).frames) {
				if (!S.current) return;
				s({
					...i,
					id: ++ae.current
				});
				let e = 105 + Math.max(0, ...i.drop || []) * 37;
				i.kind === `hit` ? (ht(!!i.finish), i.scorer && pt(ye(n)[i.scorer - 1], .1, .75), Ot()) : i.kind === `cut` ? (mt(), pt(ye(n)[i.p - 1], .22, .65)) : (i.kind === `drop` || i.drop?.some(Boolean)) && ft(ye(n)[i.p - 1], e / 1e3), await Kt(ke() ? 70 : i.kind === `hit` ? 825 : i.kind === `cut` ? 670 : e + 64);
			}
		}
		S.current && (n.result && !t.bout.result && (v(``), n.result === 3 ? gt(`draw`) : n.finish !== `Left the ring` && (gt(`win`), pt(ye(n)[n.result - 1], .48, .87), Ot(!0))), e.closed && !Wt(e) ? he() : (a(e), s(null), l(!1), ne.current = !1));
	}
	async function ve(e, t) {
		let n = x.current;
		if (ne.current) return;
		ne.current = !0, l(!0), it(), lt();
		try {
			if (e === `leave`) {
				he();
				return;
			}
			let r = e === `again` ? Ut(n.bout.hero, n.bout.rival, n.round + 1) : Gt(n, {
				action: e,
				m: t
			}, n.turn);
			r && await _e({
				...r,
				local: !0,
				v: n.v + 1,
				seat: 1
			});
		} finally {
			ne.current = !1, S.current && l(!1);
		}
	}
	useEffect(() => {
		S.current = !0, Wt(e) && gt(`start`);
		return () => {
			S.current = !1, clearTimeout(ie.current);
		};
	}, []);
	function be() {
		fe || T.used & D || (moves(T, D).some((e) => e >= 7) ? (it(), lt(), d(!u)) : pe(`You need a bottom piece`));
	}
	useEffect(() => {
		let e = (e) => {
			if (!(g || c || e.repeat || e.altKey || e.ctrlKey || e.metaKey) && (e.key === `Escape` && (e.preventDefault(), u ? d(!1) : ge()), !fe && (e.key.toLowerCase() === `u` && be(), /^[1-7]$/.test(e.key)))) {
				let t = Number(e.key) - 1 + (u ? 7 : 0);
				legal(T, t, D) && ve(`move`, t);
			}
		};
		return window.addEventListener(`keydown`, e), () => window.removeEventListener(`keydown`, e);
	});
	let O = y ? {
		...T,
		runs: lines(T.board),
		kind: `end`
	} : o, k = o?.kind === `hit`, Ce = _t(o), we = k ? o.scorer ? o.scorer - 1 : `both` : (i.turn || D) - 1, Te = f || (y ? `Final board` : k ? Ce : c ? `In the ring…` : u ? `Pick your bottom piece` : oe ? `Player ` + i.turn + `’s turn` : de ? `Your move` : `Their move`), A = T.result === 3 ? `Draw` : oe ? `P` + T.result + ` wins` : T.result === D ? `Victory` : `Defeat`;
	return jsxs(`main`, {
		"aria-label": `Ring Queenz friendly match`,
		className: `ring friendly`,
		children: [
			jsx(`div`, {
				className: `mat`,
				"aria-hidden": `true`
			}),
			jsxs(`div`, {
				className: `cabinet`,
				inert: !!g || void 0,
				children: [
					jsxs(`header`, { children: [
						jsx(`button`, {
							className: `round`,
							"aria-label": `Leave room`,
							onClick: ge,
							disabled: c,
							children: jsx(F, { id: `close` })
						}),
						jsxs(`div`, {
							className: `balance`,
							children: [jsx(F, { id: `friends` }), `FRIENDLY`]
						}),
						jsxs(`div`, {
							className: `top-ctrl`,
							children: [jsx(`button`, {
								className: `round`,
								"aria-label": `Friendly rules`,
								onClick: () => v(`rules`),
								children: jsx(F, { id: `help` })
							}), jsx(`button`, {
								className: `round`,
								"aria-label": t ? `Mute audio` : `Enable audio`,
								onClick: () => n(at()),
								children: jsx(F, { id: t ? `sound` : `mute` })
							})]
						})
					] }),
					jsxs(`div`, {
						className: `theater`,
						children: [
							jsx(`div`, {
								className: `court-label`,
								children: jsx(Et, {})
							}),
							jsx(jt, {
								pair: ce,
								frame: o,
								callout: Ce,
								result: T.result
							}),
							!le && jsx(Nt, {
								bout: T,
								data: o || T,
								local: oe,
								seat: D,
								duel: !0
							})
						]
					}),
					jsx(`div`, {
						className: `console`,
						children: ue && !y ? jsxs(`div`, {
							className: `recap`,
							children: [
								jsxs(`div`, {
									className: `mini`,
									children: [
										T.finish,
										` · Round `,
										i.round
									]
								}),
								jsx(`h2`, { children: A }),
								jsx(`div`, {
									className: `reward`,
									children: `Friendly match · No points`
								}),
								jsxs(`div`, {
									className: `scores`,
									children: [
										jsxs(`span`, { children: [me[T.hero], jsx(`b`, { children: `P1` })] }),
										jsxs(`strong`, { children: [
											T.hits[1],
											` – `,
											T.hits[2]
										] }),
										jsxs(`span`, { children: [me[T.rival], jsx(`b`, { children: `P2` })] })
									]
								}),
								jsx(`div`, {
									role: `status`,
									children: E ? `Your friend left the room.` : i.again & D ? `Waiting for your friend…` : i.again ? `Your friend wants a rematch.` : `Switch who goes first?`
								}),
								E ? jsx(`button`, {
									className: `major`,
									onClick: he,
									children: `Back to menu`
								}) : jsx(`button`, {
									className: `major`,
									disabled: !!(i.again & D) || c,
									onClick: () => ve(`again`),
									children: i.again && !(i.again & D) ? `Accept rematch` : `Rematch`
								}),
								jsxs(`div`, {
									className: `options-row`,
									children: [jsx(`button`, {
										onClick: () => b(!0),
										children: `Final board`
									}), jsx(`button`, {
										onClick: ge,
										children: `Leave match`
									})]
								})
							]
						}) : jsxs(`div`, {
							className: `game`,
							children: [
								jsxs(`div`, {
									className: `call p` + we,
									role: `status`,
									children: [jsx(`strong`, { children: Te }), jsxs(`span`, { children: [
										oe ? `Pass & play` : `Online`,
										` · R`,
										i.round
									] })]
								}),
								jsx(Ft, {
									b: T,
									frame: O,
									lock: fe || y,
									seat: D,
									cut: u,
									play: (e) => ve(`move`, e),
									notice: pe,
									ending: y
								}),
								y ? jsx(`button`, {
									className: `major back`,
									onClick: () => b(!1),
									children: `Match result`
								}) : jsxs(`div`, {
									className: `tools`,
									children: [jsxs(`button`, {
										className: `tool ` + (u ? `armed` : ``),
										onClick: be,
										"aria-label": `Uppercut`,
										"aria-pressed": u,
										disabled: fe || !!(T.used & D),
										children: [
											jsx(F, { id: `bolt` }),
											u ? `Cancel` : `Uppercut`,
											jsx(`span`, { children: T.used & D ? 0 : 1 })
										]
									}), jsxs(`div`, {
										className: `tool whose`,
										children: [jsx(I, { who: D - 1 }), oe ? `Player ` + D : `You`]
									})]
								}),
								jsx(`div`, {
									className: `foot`,
									children: y ? `Friendly match` : oe ? `Pass the device after each move` : `First to two hits • No points at stake`
								})
							]
						})
					})
				]
			}),
			jsx(Dt, {}),
			g && jsx(Yt, {
				title: g === `exit` ? `Leave this match?` : `Friendly rules`,
				close: () => v(``),
				children: g === `exit` ? jsxs(Fragment, { children: [
					jsx(`p`, { children: `Leaving ends this match for both players. Points and streaks stay the same.` }),
					jsx(`button`, {
						className: `major`,
						onClick: () => v(``),
						children: `Keep playing`
					}),
					jsx(`button`, {
						className: `flat`,
						onClick: () => ve(`leave`),
						children: `Leave match`
					})
				] }) : jsxs(Fragment, { children: [
					jsx(`p`, { children: `Line up four hearts or stars for one hit. Pieces clear and the ones above drop. First to two hits wins. Five in a row or two lines together knock out your opponent.` }),
					jsx(`p`, { children: `Once per game, tap Uppercut and pull out one of your own bottom pieces. No hints or points in a friendly match.` }),
					jsx(`button`, {
						className: `major`,
						onClick: () => v(``),
						children: `Got it`
					})
				] })
			})
		]
	});
}
var $t = (e) => new Promise((t) => setTimeout(t, e));
function en({ rank: e, promoted: t = !1 }) {
	return jsx(`div`, {
		className: `levelbar` + (t ? ` promoted` : ``),
		"aria-hidden": `true`,
		children: NAMES.map((t, n) => jsx(`i`, { className: n === e - 1 ? `on newest` : n < e ? `on` : `` }, t))
	});
}
function tn({ pair: e, pick: t, rank: n, change: r, s: i, play: a, busy: o, record: s, versus: c, menu: l }) {
	let d = i.beaten.length, f = i.beaten.includes(n), p = f ? corner.inApp ? `Beaten this week. Fight again for your record.` : `Beaten. Fight again for your record.` : n === RANKS ? `The toughest fighter in the ring.` : `Win to face ` + ce(n + 1) + ` at level ` + (n + 1) + `.`;
	return jsxs(`div`, {
		className: `hub`,
		children: [
			jsx(`h1`, { children: `Choose your fighter` }),
			jsx(`div`, {
				className: `picks`,
				role: `group`,
				"aria-label": `Choose your fighter`,
				children: e.map((e, n) => jsxs(`button`, {
					"aria-label": (n ? `AI fighter, ` : `Your fighter, `) + me[e],
					className: `pick p` + n,
					"aria-pressed": !n,
					onClick: () => t(n),
					children: [
						jsx(I, { who: n }),
						jsxs(`span`, { children: [jsx(`small`, { children: n ? `AI` : `You` }), me[e]] }),
						jsx(F, { id: `down` })
					]
				}, n))
			}),
			jsxs(`div`, {
				className: `options`,
				children: [
					jsxs(`div`, {
						className: `rowhead`,
						children: [jsx(`span`, { children: `Rival difficulty` }), jsxs(`span`, {
							className: `next`,
							children: [
								`Level `,
								n,
								` / `,
								RANKS
							]
						})]
					}),
					jsxs(`div`, {
						className: `levels`,
						role: `group`,
						"aria-label": `Rival difficulty`,
						children: [
							jsx(`button`, {
								"aria-label": `Lower challenge`,
								onClick: () => r(n - 1),
								disabled: o || n <= 1,
								children: jsx(F, { id: `minus` })
							}),
							jsxs(`div`, {
								"aria-live": `polite`,
								"aria-atomic": `true`,
								className: `rankname`,
								children: [jsxs(`strong`, { children: [
									jsx(F, { id: n === RANKS ? `crown` : n >= 5 ? `fire` : `glove` }),
									ce(n),
									jsxs(`span`, {
										className: `sr`,
										children: [
											`, level `,
											n,
											` of `,
											RANKS
										]
									})
								] }, n), jsx(en, { rank: n })]
							}),
							jsx(`button`, {
								"aria-label": `Raise challenge`,
								onClick: () => r(n + 1),
								disabled: o || n >= RANKS,
								children: jsx(F, { id: `plus` })
							})
						]
					}),
					jsx(`p`, { children: p }, p)
				]
			}),
			jsxs(`button`, {
				className: `major fight`,
				onClick: a,
				disabled: o,
				"aria-label": `Fight AI`,
				children: [
					jsx(F, { id: `glove` }),
					jsx(`span`, { children: o ? `Loading` : `Fight AI` }),
					jsx(`small`, { children: f ? `Beaten` : corner.inApp ? `+${PRIZE} free points` : `Level ` + n })
				]
			}),
			jsxs(`button`, {
				className: `friendly-button`,
				disabled: o,
				onClick: c,
				children: [
					jsx(F, { id: `friends` }),
					`Play a friend `,
					jsx(`small`, { children: `No points` })
				]
			}),
			corner.inApp && l && jsx(`p`, {
				className: `points-note`,
				children: l
			}),
			jsxs(`button`, {
				className: `daily`,
				disabled: o,
				onClick: s,
				children: [
					jsx(F, { id: `cup` }),
					jsxs(`div`, { children: [jsxs(`span`, { children: [`Rivals beaten `, jsx(`b`, { children: d + ` / ` + RANKS })] }), jsx(`i`, { children: jsx(`i`, { style: { width: d / RANKS * 100 + `%` } }) })] }),
					jsxs(`div`, { children: [jsx(`b`, { children: i.streak }), `Streak`] })
				]
			})
		]
	});
}
// What became of the points of a won fight.
function Won({ refresh: e }) {
	let [t, n] = useState(null), [r, i] = useState(corner.saved);
	useEffect(() => {
		let t = !0;
		return n(null), r?.then((r) => {
			t && (n(r), e());
		}), () => {
			t = !1;
		};
	}, [r]);
	if (!r) return corner.inApp ? corner.note() || `Beaten before · No new points` : jsxs(Fragment, { children: [jsx(F, { id: `crown` }), `Rival beaten`] });
	if (!t) return `Saving your points…`;
	if (t.added) return jsxs(Fragment, { children: [jsx(F, { id: `crown` }), `+` + t.added + ` free points`] });
	return t.levels ? t.message : jsxs(Fragment, { children: [t.message, ` `, jsx(`button`, {
		className: `try`,
		onClick: () => i(corner.again()),
		children: `Try again`
	})] });
}
function nn({ s: e, b: t, replay: n, home: r, view: i, busy: a, refresh: f }) {
	let o = t.result === 1, s = t.result === 3 ? `Draw` : o ? `Victory` : `Defeat`, c = o && O(e.wins) !== O(e.wins - 1), l = t.rank, u = corner.next(e.beaten), d = o && u > l;
	return jsxs(`div`, {
		className: `recap ` + (o ? `won` : ``),
		children: [
			jsxs(`div`, {
				className: `mini`,
				children: [
					t.finish === `Draw` ? `Evenly matched` : t.finish,
					` · `,
					ce(l)
				]
			}),
			jsx(`h2`, { children: s }),
			jsx(`div`, {
				className: `reward`,
				children: o ? jsx(Won, { refresh: f }) : t.result === 3 ? `Even score · No points` : me[ye(t)[1]] + ` wins`
			}),
			jsxs(`div`, {
				className: `scores`,
				children: [
					jsxs(`span`, { children: [me[t.hero], jsx(`b`, { children: `You` })] }),
					jsxs(`strong`, { children: [
						t.hits[1],
						` – `,
						t.hits[2]
					] }),
					jsxs(`span`, { children: [me[ye(t)[1]], jsx(`b`, { children: `AI` })] })
				]
			}),
			jsxs(`div`, {
				className: `advancement`,
				children: [
					jsx(`div`, {
						className: `roundup`,
						children: o && e.beaten.length === RANKS ? `All ten rivals beaten!` : c ? `Belt earned · ` + O(e.wins) : o ? e.streak === 1 ? `Win streak started` : e.streak + ` wins in a row` : t.finish === `Five-piece KO` ? `Five in a row lands two hits.` : t.finish === `Counter KO` ? `Watch what falls after a clear.` : `Try your Uppercut to break a trap.`
					}),
					jsxs(`div`, {
						className: `next-bout` + (d ? ` up` : ``),
						role: `status`,
						children: [jsx(`span`, { children: d ? jsxs(Fragment, { children: [jsx(F, { id: `promote` }), `Next rival`] }) : o && e.beaten.length === RANKS ? jsxs(Fragment, { children: [jsx(F, { id: `crown` }), `Champion`] }) : `Next rival` }), jsxs(`strong`, { children: [
							ce(u),
							` · Lv `,
							u
						] })]
					}),
					jsx(en, {
						rank: u,
						promoted: d
					})
				]
			}),
			jsx(`button`, {
				className: `major`,
				disabled: a,
				onClick: n,
				children: d ? `Fight ` + ce(u) : `Rematch`
			}),
			jsxs(`div`, {
				className: `options-row`,
				children: [jsx(`button`, {
					onClick: i,
					disabled: a,
					children: `Final board`
				}), jsx(`button`, {
					onClick: r,
					disabled: a,
					children: `Change fighter`
				})]
			})
		]
	});
}
function rn() {
	let [e, t] = useState(() => ({ version: 0, state: corner.state() })), [ut2, menuSays] = useState(corner.menu), [n, r] = useState(0), [i, a] = useState(0), [o, s] = useState(`home`), [c, l] = useState(1), [u, d] = useState(null), [f, p] = useState(!0), [m, h] = useState(!1), [g, v] = useState(!0), [b, x] = useState(``), [S, ne] = useState(!1), [w, ie] = useState(null), [ae, T] = useState(!1), [oe, se] = useState(``), [le, ue] = useState(-1), [fe, pe] = useState(!1), he = useRef(!1), _e = useRef(0), be = useRef(0), xe = useRef(), Se = useRef(), O = useRef(!0), { state: Ce, version: we } = e, Te = i || corner.next(Ce.beaten), A = Ce.bout, j = o === `home`, De = o === `recap`, Oe = o === `review`, Me = S || !!b || f || !m || !!u, Ne = j || !A ? [n, c] : ye(A), Pe = (e) => {
		clearTimeout(xe.current), se(e), e && (xe.current = setTimeout(() => se(``), 1650));
	}, Fe = (e) => {
		it(), lt(), x(e);
	}, Ie = () => {
		ie(null), T(!1), ne(!1), he.current = !1, Pe(``);
	};
	function Le(e) {
		t(e), Ie();
		let i = Number(Ae(`hero`)), o = Number(Ae(`rival`)), c = ge(i) ? i : 0;
		r(c), l(ge(o) && o !== c ? o : ve(c)), a(0), s(`home`);
	}
	async function ze(e = !1) {
		let t = ++_e.current;
		he.current = !0, ne(!0), x(``), pe(!0);
		try {
			let n = await corner.ask({ action: `open` });
			if (t !== _e.current || !O.current) return;
			Le(n);
		} catch {
			t === _e.current && O.current && (Ie(), x(`error`));
		} finally {
			t === _e.current && O.current && (h(!0), pe(!1));
		}
	}
	useEffect(() => (O.current = !0, v(tt()), ze(!0), corner.onMenu(() => menuSays(corner.menu())), document.addEventListener(`visibilitychange`, st), () => {
		O.current = !1, _e.current++, clearTimeout(xe.current), clearTimeout(Se.current), ot(), document.removeEventListener(`visibilitychange`, st);
	}), []), useEffect(() => {
		function e(e) {
			if (!(e.repeat || b || u || f || e.altKey || e.ctrlKey || e.metaKey) && o === `match` && !S) {
				if (e.key === `Escape`) e.preventDefault(), ae ? T(!1) : Fe(`pause`);
				else if (e.key.toLowerCase() === `u`) Xe();
				else if (e.key.toLowerCase() === `h`) Ye();
				else if (/^[1-7]$/.test(e.key)) {
					let t = Number(e.key) - 1 + (ae ? 7 : 0);
					legal(A, t, 1) && Je(t);
				}
			}
		}
		return window.addEventListener(`keydown`, e), () => window.removeEventListener(`keydown`, e);
	});
	function Be(e) {
		S || Fe(e ? `enemy` : `hero`);
	}
	function M(e) {
		if (S) return;
		let t = +(b === `enemy`);
		it(), pt(e);
		let i = [n, c];
		e === i[1 - t] && (i[1 - t] = i[t]), i[t] = e, r(i[0]), l(i[1]), je(`hero`, i[0]), je(`rival`, i[1]), x(``), clearTimeout(Se.current), ue(t), Se.current = setTimeout(() => ue(-1), 1050);
	}
	function He(e) {
		S || (it(), lt(), a(e));
	}
	function Ue() {
		p(!1);
	}
	let We = () => Fe(``);
	function Ge() {
		it(), lt(), Ie(), x(``), s(`home`);
	}
	let N = (e) => Ne[e - 1];
	async function Ke(e) {
		for (let t of e) {
			if (!O.current) return;
			ie({
				...t,
				id: ++be.current
			});
			let e = ke(), n = t.drop ? Math.max(...t.drop) : 0, r = e ? 65 : 105 + n * 37;
			t.kind === `hit` ? (ht(!!t.finish), t.scorer && pt(N(t.scorer), .12, .75), Ot(), t.finish || gt(`hit`), await $t(e ? 430 : t.finish ? 1010 : 775)) : (t.kind === `cut` ? (mt(), pt(N(t.p), .22, .65)) : (t.kind === `drop` || n > 0) && ft(N(t.p), r / 1e3), await $t(e ? 85 : r + (t.kind === `cut` ? 510 : 62)));
		}
	}
	async function qe(e, r) {
		if (he.current || f || !m) return;
		he.current = !0, ne(!0), x(``), Pe(``), T(!1), ue(-1), clearTimeout(Se.current), it(), lt(), e === `start` && ie(null);
		let i = corner.ask({
			action: e,
			version: we,
			m: r,
			...e === `start` ? {
				hero: n,
				rival: c,
				rank: Te
			} : {}
		}).catch(() => null);
		try {
			let n;
			if (e === `play`) {
				let e = re(A, r, 1);
				n = e.state, await Ke(e.frames);
			}
			let o = await i;
			if (!O.current) return;
			if (!o) {
				x(`error`);
				return;
			}
			if (o.error) {
				Le(o), Pe(`Match refreshed`);
				return;
			}
			let c = o.state.bout;
			if (e === `start` && (t(o), a(0), s(`match`), gt(`start`), n = blank(), o.cpu != null && ie(n)), e === `hint`) {
				t(o), T(c.hint >= 7);
				return;
			}
			if (e === `forfeit`) {
				t(o), Ge();
				return;
			}
			if (o.cpu != null && (ie({
				...n,
				kind: `think`
			}), await $t(ke() ? 200 : e === `start` ? 730 : 395), await Ke(re(n, o.cpu, 2).frames)), !O.current) return;
			t(o), ie(null), c.result && (s(`recap`), gt(c.result === 3 ? `draw` : c.result === 1 ? `win` : `loss`), c.result !== 3 && pt(ye(c)[c.result - 1], .48, .87), c.result === 1 && Ot(!0));
		} catch {
			x(`error`);
		} finally {
			O.current && (ie(null), ne(!1), he.current = !1);
		}
	}
	let Je = (e) => qe(`play`, e), Ye = () => {
		A.advised ? Pe(`Hint already used`) : qe(`hint`);
	};
	function Xe() {
		it(), lt(), A.used & 1 ? Pe(`Uppercut already used`) : moves(A, 1).some((e) => e >= 7) ? (Pe(``), T(!ae)) : Pe(`You need a bottom piece first`);
	}
	let Ze = w?.used ?? A?.used ?? 0, Qe = Oe && A?.result ? {
		...A,
		runs: lines(A.board),
		kind: `end`
	} : w, $e = !Oe && !S && A?.hint != null && A.hint >= 7 === ae, et = w?.kind === `hit`, nt = _t(w), rt = et && (w.scorer ? me[N(w.scorer)] + ` · ` + nt : w.result === 3 ? `Double knockdown` : `Both fighters hit!`), ct = oe || (Oe ? A.finish : et ? rt : S ? w?.kind === `think` ? `AI is thinking…` : w?.kind === `cut` ? me[N(w.p)] + ` · Uppercut!` : w?.kind === `fall` ? `Pieces falling…` : w?.p === 2 ? `Rival’s turn` : `In the ring…` : $e ? (ae ? `Uppercut` : `Try`) + ` column ` + (A.hint % 7 + 1) : ae ? `Pick your bottom piece` : A?.count < 2 ? `Tap a column` : `Your move`), ut = et && !w.scorer ? `both` : (et ? w.scorer === 2 : S && w?.p === 2 || w?.kind === `think`) ? 1 : 0, dt = (Ce.beaten.length * PRIZE).toLocaleString(`en-US`);
	return u ? jsx(Qt, {
		first: u,
		audio: g,
		music: v,
		exit: () => {
			d(null), Ge();
		}
	}) : jsxs(`main`, {
		"aria-label": `Ring Queenz`,
		className: (j ? `home` : `ring`) + ` theme` + n,
		children: [
			jsx(`div`, {
				className: `mat`,
				"aria-hidden": `true`
			}),
			jsxs(`div`, {
				className: `cabinet`,
				inert: f || !!b || void 0,
				children: [
					jsxs(`header`, { children: [
						j ? jsx(wt, { played: () => {
							S || p(!0);
						} }) : jsx(`button`, {
							className: `round`,
							disabled: S,
							"aria-label": De || Oe ? `Back to menu` : `Pause match`,
							onClick: () => De || Oe ? Ge() : Fe(`pause`),
							children: jsx(F, { id: De || Oe ? `close` : `pause` })
						}),
						jsxs(`button`, {
							className: `balance`,
							"aria-label": `Your record, ` + dt + ` points this week`,
							disabled: S,
							onClick: () => Fe(`record`),
							children: [
								jsx(F, { id: `crown` }),
								jsx(`strong`, { children: dt }),
								corner.inApp ? ` PTS THIS WEEK` : ` PTS`
							]
						}),
						jsxs(`div`, {
							className: `top-ctrl`,
							children: [jsx(`button`, {
								"aria-label": `How to fight`,
								disabled: S,
								className: `round`,
								onClick: () => Fe(`help`),
								children: jsx(F, { id: `help` })
							}), jsx(`button`, {
								"aria-label": g ? `Mute audio` : `Enable audio`,
								"aria-pressed": g,
								className: `round`,
								onClick: () => v(at()),
								children: jsx(F, { id: g ? `sound` : `mute` })
							})]
						})
					] }),
					jsxs(`div`, {
						className: `theater`,
						children: [
							j && jsx(`div`, {
								className: `signature`,
								children: `Play4Perks Original`
							}),
							!j && jsx(`div`, {
								className: `court-label`,
								children: jsx(Et, {})
							}),
							jsx(jt, {
								pair: Ne,
								frame: w,
								home: j,
								pick: Be,
								cheer: le,
								callout: nt,
								result: j ? 0 : De || Oe ? A?.result : 0
							}),
							!j && A && jsx(Nt, {
								bout: A,
								data: w || A
							})
						]
					}),
					jsx(`div`, {
						className: `console`,
						children: j ? jsx(tn, {
							pair: Ne,
							pick: Be,
							versus: () => Fe(`friend`),
							rank: Te,
							change: He,
							play: () => qe(`start`),
							s: Ce,
							busy: S,
							record: () => Fe(`record`),
							menu: ut2
						}) : De ? jsx(nn, {
							b: A,
							s: Ce,
							busy: S,
							home: Ge,
							refresh: () => t((e) => ({ ...e, state: { ...corner.state(), bout: e.state.bout } })),
							replay: () => (a(0), qe(`start`)),
							view: () => {
								lt(), s(`review`);
							}
						}) : jsxs(`div`, {
							className: `game`,
							children: [
								jsxs(`div`, {
									className: `call p` + ut,
									role: `status`,
									children: [jsx(`strong`, { children: ct }), jsxs(`span`, { children: [
										ce(A.rank),
										` · `,
										A.rank,
										`/`,
										RANKS
									] })]
								}),
								jsx(Ft, {
									b: A,
									frame: Qe,
									lock: Me || Oe,
									cut: ae,
									play: Je,
									notice: Pe,
									ending: Oe
								}),
								Oe ? jsx(`button`, {
									className: `major back`,
									onClick: () => s(`recap`),
									children: `Match result`
								}) : jsxs(`div`, {
									className: `tools`,
									children: [jsxs(`button`, {
										className: `tool ` + (ae ? `armed` : ``),
										"aria-label": `Uppercut`,
										"aria-pressed": ae,
										onClick: Xe,
										disabled: !!(Ze & 1) || S,
										children: [
											jsx(F, { id: `bolt` }),
											ae ? `Cancel` : `Uppercut`,
											jsx(`span`, { children: Ze & 1 ? 0 : 1 })
										]
									}), jsxs(`button`, {
										className: `tool`,
										"aria-label": `Hint`,
										disabled: A.advised || S,
										onClick: Ye,
										children: [
											jsx(F, { id: `spark` }),
											`Hint`,
											jsx(`span`, { children: +!A.advised })
										]
									})]
								}),
								jsx(`div`, {
									className: `foot`,
									children: Oe ? `Final board` : ae ? `Remove your bottom piece to drop its column` : S && w?.kind === `think` ? Ze & 2 ? `Rival’s Uppercut spent` : `Rival’s Uppercut ready` : A.last?.cut && A.last.p === 2 ? `Rival used Uppercut in column ` + (A.last.col + 1) : `Line up 4 for a hit  •  First to 2 hits wins`
								})
							]
						})
					}),
					j && oe && jsx(`div`, {
						className: `toast`,
						role: `status`,
						children: oe
					})
				]
			}),
			jsx(Dt, {}),
			f && jsx(bt, {
				loading: !m,
				finished: Ue
			}),
			!f && (b === `enemy` || b === `hero`) && jsx(Xt, {
				label: b === `enemy` ? `AI fighter` : `Your fighter`,
				chosen: b === `enemy` ? c : n,
				pick: M,
				close: We
			}),
			!f && b === `friend` && jsx(Zt, {
				pair: Ne,
				close: We,
				enter: (e) => {
					x(``), d(e);
				}
			}),
			b && !f && ![
				`enemy`,
				`hero`,
				`friend`
			].includes(b) && jsx(zt, {
				type: b,
				close: We,
				open: Fe,
				s: Ce,
				forfeit: () => qe(`forfeit`),
				retry: () => ze()
			}),
			fe && m && jsx(`div`, {
				className: `toast`,
				role: `status`,
				children: `Checking score…`
			})
		]
	});
}
function an() {
	return jsx(rn, {});
}
createRoot(document.getElementById(`root`)).render(jsx(an, {}));
