// The look and the play of Candy Cartel, from the package (see README.md): its short names are the package's own.
import { createRoot, Fragment, jsx, jsxs, memo, useCallback, useEffect, useRef, useState } from '../shared/react.js';
import { BETS, POWERS, cardPoints, fresh, play } from './rules.js';
import { bank } from './bank.js';
var y = (e) => new URL(`assets/` + e, import.meta.url).href;
var b = () => window.matchMedia(`(prefers-reduced-motion: reduce)`).matches;
function ee(e) {
	try {
		return localStorage.getItem(`candy-` + e);
	} catch {
		return null;
	}
}
function x(e, t) {
	try {
		localStorage.setItem(`candy-` + e, String(t));
	} catch {}
}
var C = (e) => new Promise((t) => setTimeout(t, e));
var We = (e) => C(Math.max(0, e));
function ne({ finished: e, loading: t }) {
	let [n, r] = useState(0), [i, a] = useState(`opening`), o = useRef(!t);
	return o.current = !t, useEffect(() => {
		let t = !0, n, i = performance.now(), s = 0, c = !1, l = !1, u = b(), d = (e) => {
			e.key === `Escape` && (c = !0);
		};
		document.addEventListener(`keydown`, d);
		let f = async (e) => {
			let t = new Image();
			t.src = y(e), await t.decode(), s++;
		}, p = setTimeout(() => {
			t && !l && a(`error`);
		}, 22e3), m = [
			`stage.png`,
			`candies.png`,
			`coco.png`,
			`coco-heart.png`,
			`factory.png`,
			`crew.png`
		];
		Promise.all(m.map(f)).catch(() => {
			t && a(`error`);
		});
		let h = document.querySelector(`.intro`), g = () => {
			c = !0;
		};
		h.addEventListener(`click`, g);
		async function _(d) {
			if (!t) return;
			let f = u || c ? 1 : Math.min(1, Math.max(0, (d - i - 65) / 2550)), h = 23 + Math.floor(s * 69 / m.length) + (o.current ? 8 : 0), g = Math.min(h, Math.floor(100 * (1 - (1 - f) ** 1.22)));
			if (r(g), g === 100) {
				if (l = !0, clearTimeout(p), await C(u || c ? 0 : 205), !t) return;
				a(`leaving`), await C(u ? 0 : 395), t && e();
			} else n = requestAnimationFrame(_);
		}
		return n = requestAnimationFrame(_), () => {
			t = !1, cancelAnimationFrame(n), clearTimeout(p), h.removeEventListener(`click`, g), document.removeEventListener(`keydown`, d);
		};
	}, []), jsxs(`div`, {
		className: `intro ` + i,
		"aria-label": `P4P Games`,
		children: [jsxs(`div`, {
			className: `intro-core`,
			children: [
				jsxs(`svg`, {
					className: `brand`,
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
										x: `215.5`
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
							transform: `translate(-4.25 0)`,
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
					"aria-label": `Loading Candy Cartel`,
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
var w = [
	`Ruby Bear`,
	`Frost`,
	`Prism`,
	`Minti`,
	`DJ Coco`,
	`Fudge`,
	`Sugar Belle`,
	`Bubbles`,
	`King Caramel`
];
function ae({ id: e }) {
	return jsx(`i`, {
		className: `crew-art`,
		"aria-hidden": `true`,
		style: { backgroundPosition: e % 3 * 50 + `% ` + Math.floor(e / 3) * 50 + `%` }
	});
}
function oe({ id: e, locked: t = !1 }) {
	return jsxs(`span`, {
		className: `foil` + (t ? ` unclaimed` : ``),
		children: [
			jsx(`span`, { className: `edge` }),
			jsx(`span`, {
				className: `card-photo`,
				children: jsx(ae, { id: e })
			}),
			jsx(`span`, {
				className: `serial`,
				children: `0` + (e + 1)
			}),
			jsx(`span`, {
				className: `signature`,
				children: w[e]
			}),
			jsx(`span`, {
				className: `card-stars`,
				"aria-hidden": `true`,
				children: `✦ ★ ✦`
			}),
			!t && jsx(`span`, { className: `glint` })
		]
	});
}
function se({ cards: e, open: t, busy: n }) {
	let r = e.length, i = e[r - 1] ?? 4, a = [
		+(i === 0),
		i === 7 ? 8 : 7,
		i
	];
	return jsxs(`button`, {
		id: `album`,
		className: `collection`,
		onClick: t,
		disabled: n,
		"aria-label": `Card album, ` + r + ` of ` + w.length + ` collected`,
		children: [jsx(`span`, {
			className: `fan`,
			"aria-hidden": `true`,
			children: a.map((e, t) => jsxs(`span`, {
				className: `mini-card`,
				children: [jsx(ae, { id: e }), jsx(`b`, { children: `✦ ★ ✦` })]
			}, t))
		}, r), jsxs(`span`, {
			className: `album-plaque`,
			children: [
				jsx(`b`, { children: `Cards` }),
				` `,
				jsxs(`strong`, { children: [
					r,
					`/`,
					w.length
				] })
			]
		})]
	});
}
function ce({ cards: e, close: t, practice: n }) {
	let [r, i] = useState(null), a = e.at(-1);
	return jsx(Fragment, { children: r === null ? jsxs(`div`, {
		className: `binder`,
		children: [
			jsxs(`p`, {
				className: `owned`,
				children: [
					n ? `Practice · ` : ``,
					e.length,
					` of `,
					w.length,
					` collected`
				]
			}),
			jsx(`div`, {
				className: `crew-grid`,
				children: w.map((t, n) => {
					let r = !e.includes(n);
					return jsxs(`button`, {
						disabled: r,
						onClick: () => i(n),
						"aria-label": t + (r ? `, missing` : `, view card`),
						children: [jsx(oe, {
							id: n,
							locked: r
						}), a === n && jsx(`span`, {
							className: `latest`,
							"aria-hidden": `true`,
							children: `★`
						})]
					}, n);
				})
			}),
			jsxs(`p`, { children: [jsx(`b`, { children: `Complete the set to win instantly.` }), ` Find all nine to fill your balance to 400. Your collection survives a zero balance and clears with the next daily round.`] }),
			jsx(`p`, {
				className: `note`,
				children: `Every spin has an 8% chance to drop a card. All nine are equally likely. New cards pay 5 points and repeats pay 2, up to 400.`
			}),
			jsx(`button`, {
				className: `primary`,
				onClick: t,
				children: `Back to the decks`
			})
		]
	}) : jsxs(`div`, {
		className: `showcase`,
		children: [
			jsx(`div`, {
				className: `enlarged`,
				children: jsx(oe, { id: r })
			}),
			jsxs(`p`, { children: [
				`Card `,
				r + 1,
				` of `,
				w.length,
				` · Collected`
			] }),
			jsx(`button`, {
				className: `primary`,
				onClick: () => i(null),
				children: `All cards`
			})
		]
	}) });
}
function le({ card: e, count: t }) {
	return jsxs(`section`, {
		className: `reveal` + (e.complete ? ` full-set` : ``),
		role: `status`,
		"aria-live": `polite`,
		children: [
			jsx(`div`, {
				className: `flare`,
				"aria-hidden": `true`
			}),
			jsx(`h2`, { children: e.complete ? `Set complete!` : `Card jackpot` }),
			jsx(`div`, {
				className: `card-space`,
				children: jsxs(`div`, {
					className: `dealer`,
					children: [jsxs(`div`, {
						className: `back`,
						"aria-hidden": `true`,
						children: [jsx(`b`, { children: `?` }), jsx(`i`, { children: `★` })]
					}), jsx(oe, { id: e.id })]
				})
			}),
			jsxs(`strong`, { children: [
				e.complete ? `Instant win` : e.isNew ? `New card` : `Repeat`,
				` · +`,
				cardPoints(e),
				` pts`
			] }),
			jsxs(`span`, { children: [
				t,
				` / `,
				w.length,
				` collected`
			] })
		]
	});
}
var he = [
	`Red bear`,
	`Peppermint`,
	`Diamond`,
	`Mint candy`,
	`Donut`,
	`Chocolate`,
	`Gumball machine`,
	`Lollipop`,
	`Crown`,
	`Wild record`
];
var D = [
	[
		218,
		224,
		398,
		0,
		0,
		430,
		437
	],
	[
		622,
		222,
		389,
		432,
		0,
		820,
		434
	],
	[
		1036,
		220,
		412,
		832,
		0,
		1254,
		428
	],
	[
		212,
		620,
		416,
		0,
		439,
		422,
		786
	],
	[
		621,
		621,
		397,
		424,
		439,
		819,
		800
	],
	[
		1041,
		620,
		415,
		830,
		437,
		1254,
		805
	],
	[
		217,
		1006,
		452,
		0,
		787,
		430,
		1254
	],
	[
		620,
		1013,
		421,
		441,
		799,
		802,
		1254
	],
	[
		1019,
		1e3,
		448,
		805,
		813,
		1254,
		1254
	]
].map(([e, t, n, r, i, a, o]) => {
	let s = (e) => 100 * (e - n / 2) / (1254 - n) + `%`;
	return {
		backgroundSize: 125400 / n + `% auto`,
		backgroundPosition: s(e) + ` ` + s(t),
		clipPath: `inset(` + [
			i - t + n / 2,
			e + n / 2 - a,
			t + n / 2 - o,
			r - e + n / 2
		].map((e) => Math.max(0, 100 * e / n) + `%`).join(` `) + `)`
	};
});
function Te({ id: e }) {
	return jsxs(`span`, {
		className: `symbol k` + e,
		"aria-hidden": `true`,
		children: [jsx(`i`, {
			className: `sprite`,
			style: D[e === 9 ? 7 : e]
		}), e === 9 && jsx(`b`, { children: `WILD` })]
	});
}
var Ee = Array.from({ length: 5 }, (e, t) => t);
var De = Array.from({ length: 6 }, (e, t) => t);
var O = memo(function({ col: e, cells: t, last: n, rolling: r, land: i }) {
	let a = De.map((n) => t[n * 5 + e]);
	return jsx(`div`, {
		role: `group`,
		"aria-label": `Reel ` + (e + 1) + `, ` + a.map((e) => he[e]).join(`, `),
		className: `reel` + (r ? ` roll` : i ? ` land` : ``),
		children: jsxs(`div`, {
			className: `track`,
			children: [De.map((t) => {
				let r = t * 5 + e, i = n?.hits.includes(r);
				return jsx(`div`, {
					className: `cell` + (i ? ` match` : ``),
					children: jsx(Te, { id: a[t] })
				}, t);
			}), r && De.map((e) => jsx(`div`, {
				"aria-hidden": `true`,
				className: `cell`,
				children: jsx(Te, { id: a[e] })
			}, e + 6))]
		})
	});
});
function Oe({ state: e, spin: t, stops: n, showHits: r, celebrate: i }) {
	let a = r && e.last?.hits.length ? e.last : null;
	return jsx(`div`, {
		className: `rim` + (a ? ` hot` : ``) + (a && i ? ` paying` : ``),
		id: `rim`,
		children: jsxs(`div`, {
			className: `reels`,
			"aria-label": `Five reels with six rows`,
			children: [Ee.map((r) => jsx(O, {
				col: r,
				cells: e.cells,
				last: a,
				rolling: t && r >= n,
				land: t && r < n
			}, r)), a?.runs.map(({ ids: e, amount: t, kind: n }, r) => jsxs(`div`, {
				className: `beam` + (n === 6 ? ` special` : ``),
				style: {
					"--lag": .12 * r + `s`,
					top: Math.floor(e[0] / 5) / 6 * 100 + `%`,
					left: e[0] % 5 * 20 + `%`,
					width: 20 * e.length + `%`
				},
				children: [
					jsx(`i`, {}),
					jsx(`em`, {}),
					i && jsx(`span`, { className: `sweep` }),
					t > 0 && jsxs(`strong`, { children: [`+`, t] })
				]
			}, a.at + `-` + r))]
		})
	});
}
function qe({ end: e, time: t }) {
	let n = Math.max(0, Math.ceil((e - t) / 1e3));
	return jsx(`span`, {
		className: `digits`,
		children: [
			Math.floor(n / 3600),
			Math.floor(n / 60) % 60,
			n % 60
		].map((e) => String(e).padStart(2, `0`)).join(`:`)
	});
}
var Je = {
	album: `Candy Crew`,
	wallet: `Your points`,
	help: `How to play`,
	pays: `Winning lines`,
	complete: `400 points reached`,
	practice: `Playing for practice`,
	overdrive: `Overdrive`,
	mix: `Pick a power`,
	error: `Game paused`,
	zero: `Back to free spins`
};
// What became of today's free points: won now, won before, or not saved yet.
function Prize({ prize: e, title: t, again: n }) {
	let [r, i] = useState(null), [a, o] = useState(!1);
	useEffect(() => {
		let n = !0, r = e.saved();
		return r ? (t(`Saving your free points…`), r.then((r) => {
			n && (i(r), t(e.done() ? `You won ${r.added} free points` : `Not saved yet`));
		})) : t(`You won today’s ${bank.gift()}`), () => {
			n = !1;
		};
	}, []);
	if (!r) return null;
	return e.done() ? jsx(`p`, { children: r.message }) : jsxs(Fragment, { children: [jsx(`p`, { children: r.message || `Please try again.` }), jsx(`button`, {
		className: `primary`,
		disabled: a,
		onClick: async () => {
			o(!0);
			let t = await e.again();
			t ? (i({ message: t }), o(!1)) : n();
		},
		children: `Try again`
	})] });
}
function Ye({ name: e, close: t, open: n, state: r, practice: i, banked: a, time: o, choose: s, leave: c, tryAgain: l, watch: u, why: h }) {
	let d = useRef(null), f = e === `error`, prize = bank.prize(), [won, tell] = useState(``);
	return useEffect(() => {
		let e = d.current;
		return e.showModal(), e.querySelector(`h2`).focus({ preventScroll: !0 }), () => {
			e.close();
		};
	}, []), jsx(`dialog`, {
		ref: d,
		className: `panel ` + (e === `help` ? `help-panel` : e),
		"aria-labelledby": `modalTitle`,
		onClick: (e) => {
			e.target === d.current && !f && t();
		},
		onCancel: (e) => {
			e.preventDefault(), f || t();
		},
		children: jsxs(`article`, { children: [
			!f && jsx(`button`, {
				className: `close`,
				"aria-label": `Close`,
				onClick: t,
				children: `×`
			}),
			[
				`complete`,
				`mix`,
				`overdrive`
			].includes(e) && jsx(`div`, {
				className: `coco-card`,
				"aria-hidden": `true`
			}),
			jsx(`h2`, {
				id: `modalTitle`,
				tabIndex: `-1`,
				children: e === `complete` && won ? won : Je[e]
			}),
			e === `album` && jsx(ce, {
				cards: r.cards || [],
				close: t,
				practice: i
			}),
			e === `help` && jsxs(Fragment, { children: [
				jsxs(`p`, { children: [jsx(`b`, { children: `Start with free spins.` }), ` Match 3, 4 or 5 of a kind side by side anywhere on a horizontal row. The longest match on each row pays once.`] }),
				jsxs(`p`, { children: [jsx(`b`, { children: `Overdrive at 100.` }), ` Once your balance reaches 100, each spin costs the selected bet. Winnings go straight back into your balance. Hit zero and the next spin is free again.`] }),
				jsxs(`p`, { children: [jsx(`b`, { children: `Catch the beat.` }), ` Five spins fill the meter. On spin six, the middle reel turns wild except for jackpot symbols. At 125, 225 and 325, crossing a new high unlocks a one-spin power. Crossing several marks at once gives one choice.`] }),
				jsxs(`p`, { children: [jsx(`b`, { children: `Card jackpot.` }), ` Every spin has an 8% chance of a card. Each new character adds 5 points. Repeats add 2. Collect all nine to fill your balance to 400 and win immediately, even during free spins.`] }),
				jsxs(`p`, { children: [jsx(`b`, { children: prize ? `Win ${bank.gift()}.` : `Reach 400.` }), prize ? ` Reach 400 once a day to win ${bank.gift()} for your weekly Play4Perks meter, like in the other mini games. A new round opens every night at 12 AM Eastern.` : ` Finish with 400 points to complete the round. The next round opens 24 hours later.`] }),
				jsxs(`p`, { children: [jsx(`b`, { children: `Tap Coco` }), ` to hear her giggle. The speaker button controls her voice, the music and sound effects.`] }),
				jsx(`p`, {
					className: `note`,
					children: `20 and 50 hit less often. ` + (prize ? `The balance and the bets stay in this game. Only the ${bank.gift()} go to Play4Perks.` : `The points of this game stay in the game.`)
				}),
				jsxs(`button`, {
					className: `primary`,
					onClick: () => n(`album`),
					children: [
						`My cards · `,
						r.cards?.length || 0,
						`/9`
					]
				}),
				jsx(`button`, {
					className: `secondary`,
					onClick: () => n(`pays`),
					children: `Payouts & odds`
				}),
				i && jsx(`button`, {
					className: `secondary`,
					onClick: c,
					children: `Leave practice`
				}),
				jsx(`button`, {
					className: `secondary`,
					onClick: u,
					children: `Replay P4P intro`
				})
			] }),
			e === `pays` && jsxs(Fragment, { children: [
				jsx(`div`, {
					className: `sample`,
					children: [
						0,
						0,
						0,
						2,
						3
					].map((e, t) => jsx(`div`, { children: jsx(Te, { id: e }) }, t))
				}),
				jsxs(`div`, {
					className: `payrow`,
					children: [jsx(`span`, { children: `3 in a row` }), jsx(`b`, { children: `2×` })]
				}),
				jsxs(`div`, {
					className: `payrow`,
					children: [jsx(`span`, { children: `4 in a row` }), jsx(`b`, { children: `3×` })]
				}),
				jsxs(`div`, {
					className: `payrow`,
					children: [jsx(`span`, { children: `5 in a row` }), jsx(`b`, { children: `6×` })]
				}),
				jsxs(`div`, {
					className: `payrow`,
					children: [jsx(`span`, { children: `3 gumball machines` }), jsx(`b`, { children: `10×` })]
				}),
				jsx(`p`, { children: `Multiply by 2 points on a free spin or by your bet in Overdrive. A wild can match any candy except a gumball machine. The jackpot takes priority on its row.` }),
				jsx(`p`, { children: `The fifth free spin includes a jackpot. Other free spins have a 1 in 40 chance. In Overdrive the jackpot chance is 1 in 48 for bets of 1–10, 1 in 96 for 20, and 1 in 150 for 50.` }),
				jsx(`p`, {
					className: `note`,
					children: `Bigger bets add symbols. Estimated hit rates in Overdrive, including wild spins, are 48% for 1–10, 40% for 20 and 32% for 50. A hit means a paying line. These are simulated averages.`
				}),
				jsxs(`p`, { children: [jsx(`b`, { children: `Card jackpot · 8% per spin.` }), ` One of nine equally likely cards can land alongside any reel result. A new card pays 5 points, a repeat pays 2. The ninth distinct card finishes the round. Boost applies to lines only. Shield still refunds a bet if no line hits.`] }),
				jsxs(`p`, { children: [
					`Wins stop at a balance of `,
					400,
					`. Only the points actually credited appear in Last Win.`
				] }),
				jsx(`button`, {
					className: `primary`,
					onClick: t,
					children: `Got it`
				})
			] }),
			e === `wallet` && jsxs(Fragment, { children: [
				jsxs(`div`, {
					className: `payrow`,
					children: [jsx(`span`, { children: i ? `Practice` : `Balance` }), jsxs(`b`, { children: [r.balance, ` / 400`] })]
				}),
				prize && !i && jsxs(`div`, {
					className: `payrow`,
					children: [jsx(`span`, { children: `At 400 you win` }), jsx(`b`, { children: bank.gift() })]
				}),
				a.end > 0 && jsxs(`div`, {
					className: `payrow`,
					children: [jsx(`span`, { children: `New round in` }), jsx(`b`, { children: jsx(qe, {
						end: a.end,
						time: o
					}) })]
				}),
				jsx(`p`, {
					className: `note`,
					children: i ? `Practice is temporary and gives no points.` : prize ? `The balance stays in this game. Reach 400 to win ${bank.gift()}.` : bank.lasting() ? `Practice, saved on this device.` : `Practice. This browser cannot save your progress.`
				}),
				r.history.length > 0 ? jsxs(Fragment, { children: [jsx(`h3`, { children: `Recent spins` }), jsxs(`table`, { children: [jsx(`thead`, { children: jsxs(`tr`, { children: [
					jsx(`th`, { children: `Spin` }),
					jsx(`th`, { children: `Bet` }),
					jsx(`th`, { children: `Credit` }),
					jsx(`th`, { children: `Balance` })
				] }) }), jsx(`tbody`, { children: r.history.map((e, t) => jsxs(`tr`, { children: [
					jsxs(`td`, { children: [
						`#`,
						e.spin,
						e.card && jsx(`small`, {
							className: `history-card`,
							children: w[e.card.id]
						})
					] }),
					jsx(`td`, { children: e.bet || `Free` }),
					jsxs(`td`, { children: [
						e.refund ? `Shield ` : ``,
						`+`,
						e.win
					] }),
					jsx(`td`, { children: e.balance })
				] }, t)) })] })] }) : jsx(`p`, { children: `Spin to start your history.` }),
				i && jsx(`button`, {
					className: `primary`,
					onClick: c,
					children: `Leave practice`
				}),
				jsx(`button`, {
					className: `secondary`,
					onClick: t,
					children: `Close`
				})
			] }),
			e === `overdrive` && jsxs(Fragment, { children: [
				jsx(`p`, { children: `You hit 100! Your next spin uses points. You keep playing for points below 100 until you reach zero.` }),
				jsx(`p`, { children: `Start at 1 or pick a bet. Bets of 20 and 50 hit less often.` }),
				jsx(`button`, {
					className: `primary`,
					onClick: () => r.power ? n(`mix`) : t(),
					children: r.power ? `Pick a power` : `Choose my bet`
				})
			] }),
			e === `mix` && jsxs(Fragment, { children: [
				jsx(`p`, { children: `Your next spin gets one bonus. Choose how to play it.` }),
				jsxs(`button`, {
					className: `power`,
					onClick: () => s(`boost`),
					children: [jsx(`strong`, { children: `Bass Boost` }), jsx(`small`, { children: `Triple every payout on this spin.` })]
				}),
				jsxs(`button`, {
					className: `power`,
					onClick: () => s(`shield`),
					children: [jsx(`strong`, { children: `Sugar Shield` }), jsx(`small`, { children: `Get your bet back if no line hits.` })]
				})
			] }),
			e === `zero` && jsxs(Fragment, { children: [jsx(`p`, { children: `Your next spin is free. You keep your cards.` }), jsx(`button`, {
				className: `primary`,
				onClick: t,
				children: `Back to the decks`
			})] }),
			e === `practice` && jsxs(Fragment, { children: [
				jsx(`p`, { children: h }),
				jsx(`p`, { children: `You can still play. The points of this game stay in the game.` }),
				jsx(`button`, {
					className: `primary`,
					onClick: t,
					children: `Play`
				})
			] }),
			e === `complete` && jsxs(Fragment, { children: [
				a.last?.card?.complete && jsxs(`p`, { children: [jsx(`b`, { children: `Candy Crew complete!` }), ` All nine cards filled your balance to 400.`] }),
				prize ? jsx(Prize, { prize, title: tell, again: l }) : jsx(`p`, { children: `Your round is complete.` }),
				jsx(`p`, {
					className: `note`,
					children: `Your next round opens in`
				}),
				jsx(`div`, {
					className: `countdown`,
					children: jsx(qe, {
						time: o,
						end: a.end
					})
				}),
				jsx(`button`, {
					className: `primary`,
					onClick: c,
					children: `Play for practice`
				}),
				jsx(`button`, {
					className: `secondary`,
					onClick: t,
					children: `View board`
				})
			] }),
			e === `error` && jsxs(Fragment, { children: [jsx(`p`, { children: `We couldn’t confirm the latest balance. Reconnect to check your saved game before spinning again.` }), jsx(`button`, {
				className: `primary`,
				onClick: l,
				children: `Reconnect`
			})] })
		] })
	});
}
var Xe = .572;
function Ze({ jackpot: e, lines: t, big: n, card: r }, i = 0) {
	return e ? `cheer` : r ? `wink` : n ? `cheer` : t > 1 ? `heart` : [
		`heart`,
		`wink`,
		`smile`
	][i % 3];
}
function Qe(e, t, n, r) {
	if (r) return `open`;
	if (e === `wink`) return t >= .27 && t < .64 ? `wink` : `open`;
	let i = t % 11.4;
	return e === `idle` && i >= 5.59 && i < 6.35 ? i >= 5.75 && i < 6.17 ? `wink` : `open` : n >= 0 && n < 1.8 ? n > .2 && n < .47 || n > .86 && n < 1.1 ? `blink` : `open` : e !== `idle` && e !== `mix` || t < .55 ? `open` : i > 1.84 && i < 1.98 || i > 4.17 && i < 4.32 || i > 8.51 && i < 8.66 ? `blink` : `open`;
}
var $e = [
	[460, 4],
	[1164, 4],
	[460, 517],
	[1164, 517]
];
var et = [
	[447, 5],
	[1215, 5],
	[447, 517],
	[1215, 517]
];
var tt = [
	.12,
	.245,
	.36,
	.51,
	.79,
	1.01,
	1.13,
	1.23
];
var nt = [
	.1,
	.21,
	.32,
	.435,
	.83,
	.98,
	1.24,
	1.38,
	1.51,
	1.62
];
var rt = [
	0,
	1,
	2,
	3,
	2,
	1,
	0
];
var it = [
	0,
	1,
	2,
	3,
	2,
	3,
	2,
	1,
	0
];
var at = (e, t, n) => {
	let r = Math.max(0, Math.min(1, (n - e) / (t - e)));
	return r * r * (3 - 2 * r);
};
function ot(e, t) {
	let n = e === `heart` || e === `card`;
	if (!(n || e === `cheer` || e === `complete`)) return null;
	let r = n ? tt : nt;
	if (t < r[0] || t >= r[r.length - 1]) return null;
	let i = r.findIndex((e) => e > t) - 1, a = (n ? rt : it)[i], [o, s] = (n ? $e : et)[a], c = n ? at(.13, .38, t) * (1 - at(.93, 1.2, t)) : 0, l = n ? 0 : at(.21, .43, t) * (1 - at(1.25, 1.6, t));
	return {
		frame: a,
		cx: o,
		cy: s,
		scale: Xe / .536 - c * .188 + l * .02,
		pull: c,
		lift: l,
		heart: n,
		x: a % 2 * 768,
		y: a > 1 ? 512 : 0
	};
}
var st = Object.freeze({
	giggle: [.046, 1.87],
	sugar: [2.4, 3.78],
	jam: [4.65, 6],
	drop: [6.86, 8.14],
	sweet: [9.09, 10.12],
	overdrive: [10.905, 12.33],
	rush: [13.22, 15.3],
	woo: [15.94, 16.7],
	laugh: [16.98, 17.63],
	complete: [19.29, 20.48]
});
function ct(e = Math.random) {
	let t = !1, n = !0, r = 0, i = [], a = ``;
	return function(o, s) {
		if (o === `intro`) return t ? void 0 : (t = !0, `drop`);
		if (o === `tap`) return `giggle`;
		if (o === `win` && s < r) return;
		if (r = s + 12e3 + e() * 6e3, o === `complete`) return `complete`;
		if (o === `overdrive`) return `overdrive`;
		if (o === `card`) return e() < .5 ? `woo` : `sugar`;
		if (o === `jackpot`) return `rush`;
		if (o !== `win`) return;
		if (n) return n = !1, a = `giggle`, a;
		i.length || (i = [
			`sugar`,
			`jam`,
			`sweet`,
			`laugh`,
			`woo`,
			`giggle`
		]);
		let c = Math.floor(e() * i.length), l = i[c] === a ? (c + 1) % i.length : c;
		return a = i.splice(l, 1)[0], a;
	};
}
var lt;
function ut() {
	return lt || (lt = fetch(y(`coco-voice.mp3`)).then((e) => {
		if (!e.ok) throw Error(`Voice unavailable`);
		return e.arrayBuffer();
	}).catch(() => (lt = null, null))), lt;
}
var dt = .34;
function ft(e, t, n, r) {
	let i = ct(), a = e.createGain();
	a.gain.value = .9, a.connect(t);
	let o = null, s = 0, c = null, l;
	function u() {
		return l || (l = ut().then((t) => {
			if (!t) throw Error(`No voice`);
			return e.decodeAudioData(t.slice(0));
		}).catch(() => (l = null, null))), l;
	}
	u();
	function d(t, n, r) {
		let i = t.gain, a = e.currentTime;
		i.cancelScheduledValues(a), i.setTargetAtTime(n, a, r);
	}
	function f(e) {
		d(n, e ? .112 : dt, e ? .028 : .115), d(r, e ? .32 : .65, e ? .024 : .09);
	}
	function p() {
		if (s++, c = null, o) {
			o.node.onended = null;
			try {
				o.node.stop();
			} catch {}
			o.node.disconnect(), o = null;
		}
		f(!1);
	}
	async function m(t) {
		if (document.hidden || (c || o) && t !== `card` && t !== `jackpot` && t !== `overdrive` && t !== `complete`) return;
		let n = performance.now(), r = i(t, n);
		if (!r) return;
		(o || c) && p();
		let l = ++s;
		c = r;
		let d = await u();
		if (l !== s || (c = null, !d || document.hidden || performance.now() - n > 1800)) return;
		let [m, h] = st[r], g = e.createBufferSource();
		g.buffer = d, g.connect(a);
		let _ = e.currentTime + .028;
		o = {
			node: g,
			start: _,
			name: r,
			from: m,
			duration: h - m
		}, g.onended = () => {
			g.disconnect(), o?.node === g && (o = null, f(!1));
		}, f(!0), g.start(_, m, h - m);
	}
	function h() {
		if (!o || e.state !== `running`) return null;
		let { start: t, from: n, name: r, node: i, duration: a } = o, s = e.currentTime - t;
		if (s < 0 || s > a) return null;
		let c = i.buffer.sampleRate, l = i.buffer.getChannelData(0), u = Math.max(0, Math.floor((n + s - .022) * c)), d = Math.min(l.length, u + Math.floor(c * .055)), f = 0;
		for (let e = u; e < d; e += 4) f += l[e] * l[e];
		return {
			name: r,
			level: Math.min(1, Math.sqrt(f * 4 / Math.max(1, d - u)) * 6.2),
			t: s,
			duration: a
		};
	}
	return {
		say: m,
		frame: h,
		end: p
	};
}
var pt;
var j;
var mt;
var ht;
var gt;
var _t;
var vt = !0;
var yt = !1;
function bt() {
	return vt = ee(`muted`) !== `1`, vt && ut(), vt;
}
function xt(e) {
	vt = e, x(`muted`, +!e), vt ? Et() : wt();
}
function St(e) {
	vt && pt?.say(e);
}
function Ct() {
	return pt?.frame() || null;
}
function wt() {
	pt?.end(), ht?.pause(), j?.suspend().catch(() => {});
}
function Tt() {
	yt && Et();
}
function Et() {
	if (vt && typeof window < `u` && !document.hidden) {
		yt = !0;
		try {
			if (!ht) {
				ht = new Audio(y(`mixtape.mp3`)), ht.loop = !0;
				let e = window.AudioContext || window.webkitAudioContext;
				if (e) {
					j = new e();
					let t = j.createDynamicsCompressor();
					t.threshold.value = -10, t.ratio.value = 6, t.connect(j.destination), mt = j.createGain(), mt.gain.value = .65, mt.connect(t), _t = j.createGain(), _t.gain.value = .34, j.createMediaElementSource(ht).connect(_t).connect(t), pt = ft(j, t, _t, mt), gt = j.createBuffer(1, j.sampleRate * 2, j.sampleRate);
					let n = gt.getChannelData(0);
					for (let e = 0; e < n.length; e++) n[e] = Math.random() * 2 - 1;
				} else ht.volume = .28;
			}
			j?.resume().catch(() => {}), ht.paused && ht.play().catch(() => {});
		} catch {}
	}
}
function M(e, t, n, r, i = 0, a = 0, o = !1) {
	if (!vt || !j || j.state === `closed` || !mt || document.hidden) return;
	let s = j.currentTime + i, c = o ? j.createBufferSource() : j.createOscillator(), l = c;
	o && (c.buffer = gt, c.loop = !0, l = j.createBiquadFilter(), l.type = `bandpass`, l.Q.value = 1.1, c.connect(l));
	let u = j.createGain();
	if (l.frequency.setValueAtTime(e, s), l.frequency.exponentialRampToValueAtTime(t, s + n), u.gain.setValueAtTime(1e-4, s), u.gain.linearRampToValueAtTime(r, s + Math.min(.022, n * .12)), u.gain.exponentialRampToValueAtTime(1e-4, s + n), l.connect(u), j.createStereoPanner) {
		let e = j.createStereoPanner();
		e.pan.value = a, u.connect(e).connect(mt);
	} else u.connect(mt);
	c.start(s), c.stop(s + n + .004);
}
function Dt() {
	M(720, 390, .108, .19), M(2450, 1300, .07, .13, .01, 0, !0);
}
function Ot() {
	M(270, 46, .43, .4), M(3300, 570, .31, .2, 0, 0, !0), M(240, 2400, 1.52, .37, .035, 0, !0);
	for (let e = 0; e < 28; e++) M(3200, 850, .052, .14, .063 * e + 6e-4 * e * e, Math.sin(e * .48) * .63, !0);
}
function kt(e) {
	let t = (e - 2) * .36;
	M(320, 72, .16, .39, 0, t), M(3600, 640, .116, .39, .002, t, !0), M(1040 + e * 128, 955 + e * 128, .205, .077, .019, t);
}
function At(e, t = !1) {
	if (j && vt) {
		for (let t = 0; t < Math.min(e * 2 + 3, 14); t++) {
			let e = .08 * t, n = 1370 + Math.random() * 1550;
			M(n, n * .82, .29, .063, e, Math.sin(t) * .64), M(550, 940, .074, .085, e);
		}
		if (t) {
			M(190, 43, .86, .49), M(680, 5800, 1.11, .48, 0, 0, !0), M(350, 90, .6, .34, .42);
			for (let e = 0; e < 34; e++) {
				let e = .28 + Math.random() * 1.46, t = Math.random() * 1.6 - .8;
				M(2200, 760, .24, .16, e, t, !0), M(650 + Math.random() * 960, 150, .17, .105, e, t);
			}
		}
	}
}
function jt() {
	M(580, 5800, .44, .31, 0, -.45, !0), M(220, 82, .2, .25, .06, -.3), M(6200, 750, .24, .27, .39, .4, !0), M(160, 45, .38, .38, .6), M(1940, 3130, .22, .084, .635, .14);
}
function Mt(e, t) {
	let n = document.createElement(`canvas`);
	return n.width = e, n.height = t, n;
}
function Nt(e, t, n, r, i, a, o = 4) {
	let s = Mt(r, i), c = s.getContext(`2d`);
	return c.save(), c.translate(-t - 2048, -n), c.shadowColor = `#000`, c.shadowBlur = o, c.shadowOffsetX = 2048, c.fill(new Path2D(a)), c.restore(), c.globalCompositeOperation = `source-in`, c.drawImage(e, -t, -n), (e) => e.drawImage(s, t, n);
}
function Pt(e, t, n, r, i, a) {
	e.save(), e.translate(t + i, n + a), e.rotate(r), e.translate(-t, -n);
}
function Ft(e) {
	let t = Mt(240, 240), n = t.getContext(`2d`);
	return n.beginPath(), n.arc(120, 120, 120, 0, Math.PI * 2), n.clip(), n.drawImage(e, 563, 357, 214, 52, 0, 0, 240, 240), (e, n, r, i) => {
		e.save(), e.translate(n, r), e.scale(.916, .218), e.rotate(i), e.drawImage(t, -120, -120), e.restore(), e.save();
		let a = e.createLinearGradient(n - 100, r - 20, n + 85, r + 12);
		a.addColorStop(0, `#fffcf800`), a.addColorStop(.23, `#fff7e92c`), a.addColorStop(.37, `#fffdfe00`), a.addColorStop(.68, `#ffe4ed00`), a.addColorStop(.74, `#fffbd943`), a.addColorStop(1, `#ffe4ed00`), e.fillStyle = a, e.beginPath(), e.ellipse(n, r, 109, 26, 0, 0, Math.PI * 2), e.fill(), e.restore();
	};
}
function It(e) {
	let t = Nt(e, 711, 273, 119, 83, `M717 288 Q751 272 798 286 Q820 294 821 319 Q811 346 776 346 Q742 346 731 333Z`, 3.2), n = Nt(e, 840, 250, 117, 90, `M851 303 Q864 267 918 261 L949 263 L944 309 Q920 332 885 329 Q854 329 851 303Z`, 3.2);
	return (e, r) => {
		(r === `blink` || r === `wink`) && t(e), r === `blink` && n(e);
	};
}
function Lt(e) {
	let t = Mt(887, 624), n = t.getContext(`2d`);
	n.save(), n.clip(new Path2D(`M0 444L44 441L103 366L563 366Q669 342 779 365L801 366L862 441L887 444V624H0Z`)), n.drawImage(e, 0, 0), n.restore(), n.save(), n.translate(918, 0), n.scale(-1, 1), n.clip(new Path2D(`M529 367L566 367C610 350 716 349 776 366L798 377L813 409L800 442L529 442Z`)), n.drawImage(e, 0, 0), n.restore();
	let r = n.createLinearGradient(0, 364, 0, 370);
	r.addColorStop(0, `#ffb95f`), r.addColorStop(.4, `#fff4e1`), r.addColorStop(1, `#ac0955`), n.fillStyle = r, n.fillRect(345, 365, 217, 4);
	for (let t of [
		410,
		441,
		487,
		519
	]) n.drawImage(e, t - 10, 363, 21, 30, t - 10, 363, 21, 30);
	return t;
}
function Rt(e, t) {
	let n = Mt(887, 451), r = n.getContext(`2d`);
	r.drawImage(t, 0, 0, 887, 420);
	let i = r.createLinearGradient(0, 0, 0, 430);
	i.addColorStop(0, `#1f041ae0`), i.addColorStop(.21, `#20051b14`), i.addColorStop(.59, `#22032200`), i.addColorStop(.91, `#560638cc`), i.addColorStop(1, `#500832`), r.fillStyle = i, r.fillRect(0, 0, 887, 451);
	let a = r.createLinearGradient(0, 397, 0, 451);
	return a.addColorStop(0, `#000`), a.addColorStop(1, `#0000`), r.globalCompositeOperation = `destination-in`, r.fillStyle = a, r.fillRect(0, 0, 887, 451), r.globalCompositeOperation = `source-over`, Nt(e, 0, 0, 145, 71, `M26 7L122 7L120 26L105 39L88 40L88 48L109 49L106 56L37 65L17 56L18 42Z`, 3)(r), n;
}
function zt(e, t, n) {
	let r = Nt(t, 40, 0, 1050, 960, `M38 -20H613L719 21L636 183L609 310L701 456L768 428L916 426L1047 319L1057 542L777 551L595 631L512 886L55 957Z`, 6), i = Nt(t, 541, 0, 573, 495, `M621 -36L1092 -36L1087 375L997 471L919 469L921 388L902 434Q837 499 768 423L756 399L770 479L694 478L662 411L607 401L596 275L659 200L646 104Z`, 2.8);
	return {
		body: Nt(t, 419, 364, 678, 660, `M454 1055L451 810L483 671L496 590Q503 523 575 528L731 511L776 475L779 398L905 397L905 478L951 514L1013 535L1067 545L1077 681L1055 811L1044 1035Z`, 2.4),
		arm: Nt(t, 1040, 347, 228, 643, `M1050 357H1265V969H1114L1053 886L1066 736L1064 665L1077 631L1062 607L1059 559L1070 537L1051 511Z`, 1.6),
		head: i,
		hair: r,
		background: Rt(e, n),
		booth: Lt(e),
		disc: Ft(e)
	};
}
var Bt = 2 * Math.PI, { sin: N, cos: P } = Math, Vt = (e) => Math.max(0, Math.min(1, e)), Ht = (e, t, n) => {
	let r = Vt((n - e) / (t - e));
	return r * r * (3 - 2 * r);
}, Ut = (e, t, n, r = .12) => Ht(t, t + r, e) * (1 - Ht(n - r, n, e)), Wt = `M0 8C-20 -5 -5 -14 0 -6C5 -14 20 -5 0 8Z`, Gt = `M0 -10Q1 -1 7 0Q1 1 0 10Q-1 1 -7 0Q-1 -1 0 -10`, Kt, qt;
function Jt(e, t, n, r, i, a) {
	let o = e.createRadialGradient(t, n, 0, t, n, r);
	o.addColorStop(0, `#fff`), o.addColorStop(.24, a), o.addColorStop(1, `transparent`), e.globalAlpha = Vt(i), e.fillStyle = o, e.fillRect(t - r, n - r, r * 2, r * 2);
}
function Yt(e, t, n, r, i, a = 0) {
	e.save(), Jt(e, t, n, 2 * r, i * .55, `#ffbe44`), e.globalAlpha = Vt(i), e.fillStyle = `#fffbda`, e.translate(t, n), e.rotate(a), e.scale(r / 9, r / 8), e.fill(Kt), e.restore();
}
function F(e, t, n, r, i) {
	for (let a = 0; a < 7; a++) {
		let o = (t - a * .115) / 1.24;
		if (o <= 0 || o >= 1) continue;
		let s = i ? (2 - o) * o * (222 + a % 3 * 24) : o * (124 + a % 3 * 26), c = i ? o * o * 1.27 : o, l = n + s + N(7 * o + a) * 14, u = r + (a % 3 - 1) * 18 - c * (106 + a % 2 * 27) + N(o * 6) * 10, d = Math.sin(o * Math.PI) ** .65 * (1.15 + a % 3 * .32);
		e.save(), Jt(e, l, u, 21 * d, .53, `#ff148a`), e.translate(l, u), e.rotate(N(5 * o + a) * .45), e.scale(d, d), e.globalAlpha = Vt(d), e.globalCompositeOperation = `source-over`, e.fillStyle = a % 3 == 0 ? `#ffcf35` : `#ff3396`, e.strokeStyle = `#fff5cc`, e.lineWidth = 1.1, e.fill(qt), e.stroke(qt), e.restore();
	}
}
function Xt(e, t, n, r, i, a, o, s, c) {
	let l = ((P(t * Bt * 2) + 1) * .5) ** 3;
	e.save(), e.globalCompositeOperation = `lighter`;
	for (let n = 0; n < 3; n++) Jt(e, 411 + n * 53, 424, 26, .34 + .25 * N(t * 8 + n * 2) + .36 * r, `#ff39bb`);
	for (let n = 0; n < 3; n++) for (let i = 0; i < 2; i++) {
		let a = (i ? t * 2.45 : o) + n * Bt / 3;
		if (N(a) < .02) continue;
		let s = i ? 672 : 246, c = Math.min(1, N(a) * 4);
		Yt(e, s + P(a) * 119, 388 + N(a) * 28, 5 + r * 3, c), e.strokeStyle = `#fff9c3`, e.lineWidth = 1.6, e.globalAlpha = c * .74, e.beginPath(), e.ellipse(s, 388, 119, 28, 0, a - .31, a), e.stroke();
	}
	for (let a of n) {
		let n = (t * a.v + a.phase) % 1, o = a.x + N(6 * n + a.x) * 24, s = 416 - n * 382;
		if (o > 365 && o < 601 && s > 46 && s < 320) continue;
		let c = N(n * Math.PI) * (.5 + .42 * N(18 * n + a.x)), l = a.r * (1 + .68 * r + .9 * i);
		a.cross ? Yt(e, o, s, l * 2.15, c, t * .43) : Jt(e, o, s, l * 2.84, c, `#ff99bf`);
	}
	for (let n = 0; n < 4; n++) {
		let r = (t * .21 + n * .244) % 1;
		Yt(e, 141 + r * 599, 466 + n % 2 * 93 + N(r * 8) * 8, 5 + l * 5, .62 * N(r * Math.PI) ** 2, .6);
	}
	s && F(e, a, s.x, s.y, c), e.restore();
}
async function Zt(e) {
	let t = new Image();
	return t.src = y(e), await t.decode(), t;
}
function Qt(e, t, n, r, i) {
	e.save(), e.globalCompositeOperation = `lighter`;
	for (let i = 0; i < 2; i++) {
		e.save(), e.translate(i ? 756 : 133, 43), e.rotate((i ? 1 : -1) * (.56 + .32 * N(t * 2.8 + i)));
		let a = e.createLinearGradient(0, 0, 0, 380);
		a.addColorStop(0, `#ffdcb9`), a.addColorStop(1, `#ff117f00`), e.globalAlpha = .12 + n * .31 + r * .19, e.fillStyle = a, e.beginPath(), e.moveTo(-16, 0), e.lineTo(15, 0), e.lineTo(108, 393), e.lineTo(-114, 393), e.fill(), e.restore();
	}
	if (n > .01) for (let t = 0; t < 4; t++) {
		let a = i - .17 - t * .28;
		if (a < 0 || a > 1.27) continue;
		let o = [
			692,
			235,
			739,
			142
		][t], s = [
			116,
			154,
			232,
			98
		][t];
		for (let i = 0; i < 21; i++) {
			let c = i / 21 * Bt + t, l = (98 + 58 * r) * (1 + .18 * N(i * 53)), u = o + l * P(c) * a, d = s + l * N(c) * a + 84 * a * a, f = n * Vt((1.26 - a) * 1.8);
			e.lineWidth = 2.6, e.globalAlpha = f * .76, e.strokeStyle = [
				`#ffbd49`,
				`#ff72bc`,
				`#40eaff`,
				`#fff3ab`
			][i % 4], e.beginPath(), e.moveTo(u, d), e.lineTo(u - 10 * P(c), d - 10 * N(c) - a * 15), e.stroke(), i % 3 == 0 && Yt(e, u, d, 6, f, a + c);
		}
	}
	e.restore();
}
function $t(e, t, n, r, i, a, o) {
	let { x: s, y: c, frame: l, cx: u, cy: d, scale: f, heart: p, pull: m, lift: h } = t, g = p ? m * 2 * N(r * 14) : h * 4 * P((r - .54) * 14), _ = i + h * 9, v = Math.max(31, a - 6 * m - 4 * h - g);
	if (e.save(), e.translate(_, v), e.rotate(o * .46), e.scale(f, f), e.translate(-(u - s), -(d - c)), e.drawImage(n, s, c, 768, 512, 0, 0, 768, 512), e.save(), e.globalCompositeOperation = `lighter`, Yt(e, u - s, 45, 10 + 4 * N(r * 10), .85, r * 4), p && l >= 2) {
		let t = l === 2 ? 473 : 408, n = Ut(r, .365, 1.01, .12);
		Jt(e, t, 334, 64, .6 * n, `#ff4089`), Yt(e, t - 36, 339, 13, .85 * n, r * 5);
		let i = e.getTransform().transformPoint({
			x: t,
			y: 334
		});
		e.save(), e.translate(t, 334);
		let a = 1.58 + .35 * N(r * 19);
		return e.scale(a, a), e.globalAlpha = n, e.fillStyle = `#ff205c`, e.strokeStyle = `#fff2a5`, e.lineWidth = 1.2, e.fill(qt), e.stroke(qt), e.restore(), e.restore(), e.restore(), i;
	}
	if (!p && l >= 2) {
		let t = l === 3 ? [[182, 78], [638, 78]] : [[295, 214], [597, 214]];
		for (let [n, i] of t) Jt(e, n, i, 57, .24, `#ffb360`), Yt(e, n - 15, i - 17, 15, .89, r * 4);
	}
	return e.restore(), e.restore(), null;
}
function en(e) {
	if (!e || typeof Path2D > `u`) return;
	let t = e.getContext(`2d`);
	if (!t) return;
	Kt ?? (Kt = new Path2D(Gt)), qt ?? (qt = new Path2D(Wt));
	let n = new Path2D(`M131 28H793V137H887V617H0V137H131Z`), r = window.matchMedia(`(prefers-reduced-motion: reduce)`), i = Array.from({ length: 44 }, (e, t) => ({
		x: 88 + Math.random() * 710,
		phase: Math.random(),
		v: .1 + Math.random() * .174,
		r: 1.1 + Math.random() * 2.6,
		cross: t % 4 == 0
	})), a = !0, o, s, c = 0, l = 0, u = 0, d = 0, f = 0, p = 0, m = 0, h = 0, g = {}, _ = `idle`, v = -10, y = -10, b = -10, ee = null;
	function x() {
		y = b = l;
	}
	function te(x) {
		if (!a || !s || document.hidden) return;
		let S = r.matches;
		if (!S && (o = requestAnimationFrame(te), x - c < 1e3 / 60 - 1)) return;
		let C = S ? 0 : Math.min(.08, (x - c) / 1e3);
		c = x, l += C;
		let ne = (e, t, n = 8) => S ? 0 : e + (t - e) * (1 - Math.exp(-C * n)), w = e.parentElement.dataset.reaction;
		_ !== w && (_ = w, v = l, ee = null, _ !== `mix` && _ !== `idle` && (b = l));
		let T = l - v, re = Ct(), ie = re && (re.name === `giggle` || re.name === `laugh`), ae = Ut(l - y, 0, 1.8, .18), oe = _ !== `idle` && _ !== `mix`, se = _ === `cheer` || _ === `complete` || _ === `card`, ce = S ? null : ot(_, T), le = ce && g[ce.heart ? `heart` : `cheer`];
		d = ne(d, +(_ === `mix`)), f = ne(f, +!!se), p = ne(p, +!!oe, 11), h = ne(h, ie ? 1 : ae, 12), m = ne(m, re?.level || 0, 18);
		let ue = Qe(_, T, ie ? re.t : l - y, S), de = _ === `wink` ? Ut(T, .11, .8, .2) : _ === `idle` ? Ut(T % 11.4, 5.59, 6.35, .19) : 0, fe = l * Bt * 2, pe = N(fe - .55) * .72 + N(fe * .5) * .36, me = N(l * 2.82), he = h * N(l * 23), ge = oe ? Math.sin(Math.PI * Vt(T / .64)) * p : 0, _e = me * 7 + N(fe * .5) * (3 + p * 7) + 8 * ge, ve = N(l * 2.5) * 2 + pe * (3 + d * 2 + p * 3.8) + he * 3.8 + m * 2, ye = N(l * 2.65) * .031 + N(fe * .5) * (.017 + d * .015 + p * .022) - h * .044 + ge * .023 - de * .065;
		u += C * (1.32 + d * 2.82 + f * 3);
		let be = -u + N(fe * .5) * .2;
		t.clearRect(0, 0, 887, 624), t.drawImage(s.background, 0, 0), t.save(), t.clip(n), S || Qt(t, l, p, f, T);
		let xe = 475 + _e, Se = Math.max(35, 40 + ve), Ce = null;
		if (le) Ce = $t(t, ce, le, T, xe, Se, ye), Ce && (ee = Ce);
		else {
			t.save(), t.translate(xe - 812 * Xe, Se), t.scale(Xe, Xe), Pt(t, 737, 393, .018 * N(l * 3.12 - .65) + ye * .3, 0, 0), s.hair(t), t.restore(), Pt(t, 827, 743, .012 * me + .012 * pe * p, 0, 3 * N(fe - .48) + he * 6), s.body(t), t.restore(), Pt(t, 839, 455, ye, 0, -ge * 4 + he * 2), s.head(t), g.eyes?.(t, ue), t.globalCompositeOperation = `lighter`, Jt(t, 635, 344, 44, .16 + .13 * P(fe) + p * .26, `#ffb545`), Jt(t, 1018, 309, 44, .16 + .13 * P(fe) + p * .26, `#ffb545`), Yt(t, 810, 70, 14 + f * 10, .59 + .32 * P(l * 4), l * .53), Yt(t, 727, 459, 9, .47 + .39 * P(fe * .5)), ue === `wink` && Yt(t, 698, 294, 13 + 4 * N(l * 22), .97, l * 3.6), t.restore();
			let e = N(l * 3.1) * .032 + N(fe * .5) * .022 + p * .06 + ge * .08 + he * .016;
			if (Pt(t, 1127, 821, e, 0, -35 - 9 * p - 6 * m - 21 * ge), s.arm(t), Ce = t.getTransform().transformPoint({
				x: 1129,
				y: 392
			}), t.restore(), t.restore(), !S) {
				t.save(), t.globalCompositeOperation = `lighter`;
				let e = (1 + N(fe)) * .5;
				Yt(t, Ce.x, Ce.y - 10, 5 + 4 * e + p * 5, .75, l * .4), (l - b > 1.85 || _ === `heart` || se) && (t.translate(Ce.x, Ce.y - 23 - e * 2), t.scale(.87 + .23 * e, .87 + .23 * e), t.fillStyle = `#ff65ae`, t.globalAlpha = .95, t.fill(qt)), t.restore();
			}
		}
		if (t.restore(), t.drawImage(s.booth, 0, 0), t.drawImage(s.background, 0, 0, 887, 29, 0, 0, 887, 29), s.disc(t, 247, 383, be), s.disc(t, 671, 383, u * 1.28), !S) {
			t.save(), t.clip(n);
			let e = !!ee && l - y > 1.85, r = e ? T - .37 : l - b, a = e ? ee : !le && (_ === `heart` || se) && l - y > 1.85 ? null : Ce;
			Xt(t, l, i, d, f, r, be, a, e), t.restore();
		}
	}
	function S() {
		cancelAnimationFrame(o), s && !document.hidden && a && (c = performance.now(), r.matches ? te(c) : o = requestAnimationFrame(te));
	}
	Promise.all([
		`stage.png`,
		`coco-heart.png`,
		`factory.png`
	].map(Zt)).then((e) => {
		a && (s = zt(...e), S());
	}).catch(() => {});
	for (let [e, t] of [
		[`eyes`, `blink`],
		[`heart`, `love`],
		[`cheer`, `cheer`]
	]) Zt(`coco-` + t + `.png`).then((t) => {
		a && (g[e] = e === `eyes` ? It(t) : t);
	}).catch(() => {});
	return e.addEventListener(`tickle`, x), document.addEventListener(`visibilitychange`, S), r.addEventListener?.(`change`, S), () => {
		a = !1, cancelAnimationFrame(o), e.removeEventListener(`tickle`, x), document.removeEventListener(`visibilitychange`, S), r.removeEventListener?.(`change`, S);
	};
}
function tn(e, t = 45, n = !1) {
	if (b() || !Element.prototype.animate || !e) return;
	let r = e.getBoundingClientRect(), i = [
		`#ff4089`,
		`#ffdc59`,
		`#fff6da`,
		`#52ebcd`,
		`#b282ff`
	];
	for (let e = 0; e < t; e++) {
		let t = document.createElement(`i`);
		t.className = `confetti`;
		let a = 3 + Math.random() * (n ? 4 : 6), o = n ? (e % 2 ? .83 : .17) + .18 * (Math.random() - .5) : .15 + .7 * Math.random(), s = r.left + r.width * o, c = r.top + r.height * (.23 + .37 * Math.random());
		t.style.cssText = `top:` + c + `px;left:` + s + `px;width:` + a + `px;height:` + a * 1.65 + `px;background:` + i[e % i.length];
		let l = n ? r.width * (Math.random() - .47) * .4 : window.innerWidth * (Math.random() - .5) * .79, u = 1.4 * window.innerHeight, d = window.innerHeight * (.58 + .68 * Math.random());
		document.body.append(t);
		let f = Array.from({ length: 18 }, (e, t) => {
			let n = t / 17;
			return {
				transform: `translate(` + n * l + `px,` + (u * n * n - d * n) + `px) rotate(` + 720 * n + `deg) rotateY(` + 1080 * n + `deg)`,
				opacity: Math.min(1, 4 * (1 - n))
			};
		}), p = t.animate(f, {
			duration: 1250 + Math.random() * 850,
			delay: Math.random() * 145,
			fill: `both`
		});
		p.onfinish = p.oncancel = () => t.remove();
	}
}
function nn() {
	if (b() || !Element.prototype.animate) return;
	let e = document.getElementById(`balance`).getBoundingClientRect();
	for (let t of document.querySelectorAll(`.beam`)) {
		let n = t.getBoundingClientRect();
		for (let t = 0; t < 6; t++) {
			let r = document.createElement(`i`);
			r.className = `chip`;
			let i = n.left + Math.random() * n.width, a = n.top + n.height * .5;
			r.style.cssText = `top:` + a + `px;left:` + i + `px`;
			let o = e.left + e.width / 2 - i, s = e.top + e.height * .57 - a;
			document.body.append(r);
			let c = r.animate([
				{
					transform: `scale(.15)`,
					opacity: 0
				},
				{
					transform: `translate(` + o * .13 + `px,-44px) scale(1)`,
					offset: .28,
					opacity: 1
				},
				{
					transform: `translate(` + o + `px,` + s + `px) scale(.45)`,
					opacity: .1
				}
			], {
				duration: 690,
				delay: t * 45 + 175,
				easing: `ease-in`,
				fill: `both`
			});
			c.onfinish = c.oncancel = () => r.remove();
		}
	}
}
function rn(e) {
	if (!e || b() || !Element.prototype.animate) return;
	let t = e.querySelector(`.dealer .foil`), n = e.querySelector(`.fan`);
	if (!t || !n) return;
	let r = t.getBoundingClientRect(), i = n.getBoundingClientRect(), a = t.cloneNode(!0);
	a.setAttribute(`aria-hidden`, `true`), a.style.cssText = `position:fixed;pointer-events:none;z-index:122;top:` + r.top + `px;left:` + r.left + `px;height:` + r.height + `px;width:` + r.width + `px;text-align:center`, document.body.append(a);
	let o = i.left + i.width * .5 - r.left - r.width * .5, s = i.top + i.height * .5 - r.top - r.height * .5;
	e.querySelector(`.reveal`).animate([{ opacity: 1 }, { opacity: 0 }], {
		duration: 340,
		fill: `forwards`
	});
	let c = a.animate([
		{ transform: `rotateZ(2deg)` },
		{
			transform: `translate(` + o * .25 + `px,` + (s * .55 - 66) + `px) rotateZ(13deg) scale(.71)`,
			offset: .42
		},
		{ transform: `translate(` + o + `px,` + s + `px) rotateZ(-12deg) scale(.16)` }
	], {
		duration: 610,
		easing: `cubic-bezier(.52,0,.32,1)`,
		fill: `both`
	});
	c.oncancel = () => a.remove(), c.onfinish = () => {
		a.remove(), n.animate([
			{ transform: `scale(1)` },
			{
				transform: `scale(1.32) rotate(8deg)`,
				filter: `brightness(1.8)`
			},
			{ transform: `scale(1)` }
		], { duration: 420 });
	};
}
function an(e, t) {
	if (!e || b() || !Element.prototype.animate) return;
	let n = document.getElementById(`rim`);
	if (!n) return;
	let r = n.getBoundingClientRect(), i = [...n.querySelectorAll(`.beam`)].map((e) => e.getBoundingClientRect()), a = i.length ? i : [r], o = [
		`#fffbd7`,
		`#ffbf32`,
		`#ff638f`,
		`#ffeb93`,
		`#95ffff`
	], s = t ? 44 : 24;
	for (let e = 0; e < s; e++) {
		let n = document.createElement(`i`), i = a[e % a.length], s = i.left + (.13 + .74 * Math.random()) * i.width, c = i.top + i.height * .5, l = o[e % o.length];
		n.className = `win-spark`, n.setAttribute(`aria-hidden`, `true`), n.style.cssText = `top:` + c + `px;left:` + s + `px;color:` + l + `;width:` + r.width * (.026 + Math.random() * .039) + `px`, document.body.append(n);
		let u = Math.random() * Math.PI * 2, d = (.15 + .18 * Math.random()) * r.width * (t ? 1.32 : 1), f = Array.from({ length: 13 }, (e, t) => {
			let n = t / 12, i = Math.cos(u) * d * n, a = (Math.sin(u) - .48) * d * n + .16 * r.width * n * n;
			return {
				transform: `translate(` + i + `px,` + a + `px) rotate(` + n * 330 + `deg) scale(` + (1.21 - .9 * n) + `)`,
				opacity: Math.min(1, n * 13, 3.8 * (1 - n))
			};
		}), p = n.animate(f, {
			duration: 640 + Math.random() * 540,
			delay: 75 + Math.random() * 300,
			fill: `both`
		});
		p.onfinish = p.oncancel = () => n.remove();
	}
}
var on = (e) => 1 + POWERS.filter((t) => e.high >= t).length;
function sn({ state: e }) {
	return jsx(`span`, {
		className: `stars`,
		"aria-label": on(e) - 1 + ` of 3 powers reached`,
		children: POWERS.map((t) => jsx(`svg`, {
			viewBox: `0 0 32 32`,
			"aria-hidden": `true`,
			children: jsx(`path`, {
				d: `M16 2.5l4.15 8.6 9.45 1.32-6.85 6.62 1.65 9.4L16 24l-8.4 4.44 1.65-9.4-6.85-6.62 9.45-1.32Z`,
				fill: e.high >= t ? `#ffcf41` : `#33001d`,
				stroke: `#ffce47`,
				strokeWidth: `2.15`,
				strokeLinejoin: `round`
			})
		}, t))
	});
}
function cn({ state: e, sound: t, spin: n, pose: r, help: i, mute: a, replay: o, practice: s, visible: c, banked: l, cards: u, openAlbum: d, busy: f, cheer: p }) {
	let m = useRef(null);
	useEffect(() => en(m.current), []);
	function h() {
		Et(), St(`tap`), m.current?.dispatchEvent(new Event(`tickle`));
	}
	return jsxs(`section`, {
		className: `left`,
		children: [jsxs(`div`, {
			className: `portrait`,
			"data-reaction": n ? `mix` : r || `idle`,
			role: `group`,
			"aria-label": `DJ Coco at the peppermint decks`,
			children: [
				jsx(`canvas`, {
					ref: m,
					width: `887`,
					height: `624`,
					className: `lights`,
					"aria-hidden": `true`
				}),
				jsx(`span`, {
					className: `stage-credit`,
					children: `Play4Perks Original`
				}),
				jsx(se, {
					cards: u,
					open: d,
					busy: f
				}),
				jsx(`button`, {
					className: `coco-tap`,
					onClick: h,
					"aria-label": `Make Coco laugh`,
					title: `Make Coco laugh`
				}),
				p && jsxs(`div`, {
					"aria-hidden": `true`,
					className: `cheer`,
					children: [jsx(`i`, {}), jsx(`strong`, { children: p })]
				}, e.last.at),
				jsx(`button`, {
					className: `toplogo`,
					onClick: o,
					"aria-label": `Replay P4P Games intro`
				}),
				jsx(`button`, {
					className: `sound`,
					onClick: a,
					"aria-pressed": t,
					"aria-label": t ? `Mute audio` : `Enable audio`,
					children: jsxs(`svg`, {
						viewBox: `0 0 32 32`,
						"aria-hidden": `true`,
						children: [jsx(`path`, {
							fill: `currentColor`,
							d: `M3 11h5l7-6v22l-7-6H3z`
						}), jsx(`path`, {
							fill: `none`,
							stroke: `currentColor`,
							strokeWidth: `2.4`,
							strokeLinecap: `round`,
							d: t ? `M19 11q4 5 0 10 M23 6q9 10 0 20` : `M20 12l8 8m0-8-8 8`
						})]
					})
				}),
				jsx(`button`, {
					className: `help`,
					"aria-label": `How to play`,
					onClick: i,
					children: `?`
				})
			]
		}), jsxs(`div`, {
			className: `mission`,
			children: [
				jsxs(`div`, {
					className: `mission-score`,
					children: [jsx(`span`, { children: s ? `Practice` : e.end ? `Goal reached` : `Daily goal` }), jsxs(`strong`, { children: [c, jsxs(`em`, { children: [
						` / `,
						400,
						` PTS`
					] })] })]
				}),
				jsxs(`div`, {
					className: `goal-track`,
					children: [jsx(`div`, { style: { width: c / 4 + `%` } }), [100, ...POWERS].map((e) => jsx(`i`, { style: { left: e / 4 + `%` } }, e))]
				}),
				jsxs(`div`, {
					className: `mission-stats`,
					children: [jsx(`span`, { children: e.paid ? `Overdrive` : `Warm-up` }), jsx(`span`, { children: bank.prize() && !s ? e.end ? bank.gift() + ` won` : `Win ` + bank.gift() : `Practice` })]
				})
			]
		})]
	});
}
function ln(e, n) {
	let t = e.last;
	return e.end ? bank.prize() && !n ? bank.gift() + ` won today` : t?.card?.complete ? `Set complete • 400 pts` : `400 points reached` : t ? t.bust ? `Fresh start • Spin free` : t.unlocked ? `Overdrive unlocked` : t.card ? w[t.card.id] + ` • Spin +` + t.win + ` pts` : t.refund ? `Shield saved ` + t.refund + ` pts` : t.jackpot ? `Candy jackpot +` + t.win + ` pts` : t.win ? (t.runs.length === 1 ? `Line hit` : t.runs.length + ` lines`) + `  +` + t.win + ` pts` : e.paid ? `Overdrive • ` + e.balance + ` / 400` : `Overdrive at 100` : bank.prize() && !n ? `Win ` + bank.gift() : `Reach 400 to win`;
}
function un(e) {
	return e > 0 ? `+` + e : `0`;
}
function dn() {
	let [V, G] = useState(``), q = useRef(!1), [e, t] = useState(fresh), [n, r] = useState(!1), [i, a] = useState(null), [o, s] = useState(!0), [c, l] = useState(!0), [u, d] = useState(``), [f, p] = useState(null), [m, h] = useState(1), [g, v] = useState(!0), y = useRef(), [te, C] = useState(null), [w, re] = useState(`ready`), [ie, ae] = useState(0), [oe, se] = useState(null), [ce, ue] = useState(null), [de, pe] = useState(``), [me, he] = useState(0), [ge, _e] = useState(0), [ve, ye] = useState(null), [xe, Se] = useState(!1), Ce = e.cards || [], we = xe && e.last?.card?.isNew ? Ce.slice(0, -1) : Ce, D = (e.last?.win || 0) - (xe ? cardPoints(e.last?.card) : 0), Ee = useRef(0), De = useRef(!1), O = useRef(!0), k = useRef(), ke = useRef(), Ae = useRef(), A = useRef(!1), je = w === `rolling`, Me = w !== `ready`, Ne = i || e, Pe = Ne.end, Fe = !!e.end && !n, Ie = e.paid && m <= e.balance ? m : +!!e.paid, Le = e.power && f, Re = e.fire === 5, ze = je ? `Mixing` : Fe ? `Done` : e.power && !f && !Me ? `Power` : `Spin`, Be = je ? `•••` : Fe ? `Practice` : e.power && !f && !Me ? `Pick one` : e.paid ? Ie + (Ie === 1 ? ` pt` : ` pts`) : `Free`, Ve = e.ready > me, Ge = xe ? e.last.jackpot ? `Candy jackpot +` + D + ` pts` : D ? `Spin +` + D + ` pts` : `Card incoming!` : n && e.end ? `Practice complete` : de || (je ? Re ? `Wild remix` : Le ? f === `shield` ? `Sugar Shield` : `Bass Boost ×3` : `Coco’s mixing…` : !Me && e.power ? f ? f === `boost` ? `Bass Boost ×3` : `Sugar Shield` : `Pick a power` : !Me && Re && !Fe ? `Wild remix ready` : ln(e, n)), Je = (e, t = 2400) => {
		clearTimeout(Ae.current), pe(e), Ae.current = setTimeout(() => pe(``), t);
	}, Xe = useCallback(async (e = !1) => {
		if (!(De.current || A.current)) {
			A.current = !0, e && s(!0);
			try {
				let { state: e, practice: r } = await bank.ask();
				if (!O.current) return;
				t(e), _e(e.balance), p(null), he(Date.now()), d(r ? (G(r), `practice`) : e.end ? `complete` : e.power ? `mix` : ``), bank.lasting() || Je(`Temporary play`, 4300);
			} catch {
				O.current && d(`error`);
			} finally {
				A.current = !1, O.current && s(!1);
			}
		}
	}, []);
	useEffect(() => {
		O.current = !0, v(bt());
		let e = Number(ee(`stake`));
		return BETS.includes(e) && h(e), Xe(!0), () => {
			O.current = !1, clearTimeout(Ae.current), cancelAnimationFrame(y.current), wt();
		};
	}, [Xe]), useEffect(() => {
		let e = () => {
			if (!o && !De.current) {
				let e = Date.now();
				he(e), Pe && Pe <= e && !A.current && u !== `error` && (a(null), r(!1), Xe());
			}
		}, t = setInterval(e, Pe ? 500 : 240), i = () => {
			document.hidden ? wt() : (Tt(), !De.current && !o && !n && !u && !f ? Xe() : e());
		};
		return document.addEventListener(`visibilitychange`, i), () => {
			clearInterval(t), document.removeEventListener(`visibilitychange`, i);
		};
	}, [
		o,
		Pe,
		n,
		u,
		Xe,
		f
	]), useEffect(() => {
		let e = (e) => {
			e.code !== `Space` && e.code !== `Enter` || e.repeat || c || u || e.target !== document.body && e.target !== ke.current || (e.preventDefault(), ke.current?.click());
		};
		return window.addEventListener(`keydown`, e), () => window.removeEventListener(`keydown`, e);
	}, [c, u]);
	let Qe = () => {
		De.current || o || (d(``), l(!0));
	}, $e = () => {
		xt(!g), v(!g), g || Dt();
	}, et = (e) => {
		De.current || o || (Et(), Dt(), d(e));
	}, tt = () => {
		if (De.current) return;
		let o = n ? i : fresh();
		a(n ? null : e), t(o), _e(o.balance), r(!n), clearTimeout(Ae.current), pe(``), d(n ? `complete` : ``), p(null), h(1), he(Date.now()), n || Je(`Practice • No free points`);
	}, nt = (t) => {
		Me || Fe || (Et(), Dt(), e.paid && e.balance < t ? Je(`Need ` + t + ` points`) : (h(t), x(`stake`, t), Je(e.paid ? t >= 20 ? `Fewer hits • Bet ` + t : `Bet ` + t + (t === 1 ? ` point` : ` points`) : `At 100 • Bet ` + t)));
	};
	async function rt() {
		if (De.current || o || u || c || A.current) return;
		if (Et(), Fe) {
			d(`complete`);
			return;
		}
		if (e.power && !f) {
			d(`mix`);
			return;
		}
		if (Date.now() < e.ready) return;
		De.current = !0;
		let r = performance.now(), i = (e) => We(e - (performance.now() - r));
		clearTimeout(Ae.current), pe(``), ae(0), re(`rolling`), _e(e.balance - Ie), Ot(), St(`intro`);
		let a = b();
		se(null);
		try {
			q.current || (q.current = !0, bank.playing(n));
			let r = n ? { state: play(e, Ie, f, Date.now(), Math.random) } : await bank.ask(Ie, f);
			if (!O.current) return;
			let o = r.state;
			if (r.practice) {
				t(o), _e(o.balance), p(null), G(r.practice), d(`practice`);
				return;
			}
			if (r.error) {
				t(o), _e(o.balance), p(null), Je(r.note || (r.error === `locked` ? `Reels settling` : `Board updated`), r.note ? 5200 : 2400), o.end && d(`complete`);
				return;
			}
			let s = o.last;
			await i(1370), C(o);
			for (let e = 0; e < 5; e++) await i(1480 + 245 * e), ae(e + 1), kt(e);
			await i(2760), re(`result`), t(o), C(null), he(Date.now()), p(null), o.paid && o.balance < m && (h(1), x(`stake`, 1));
			let c = s.card, l = cardPoints(c), u = o.balance - l, g = s.win - l;
			Se(!!c);
			function _(e, t, n, r) {
				if (cancelAnimationFrame(y.current), a || e === t) {
					_e(t);
					return;
				}
				let i = performance.now(), o = (a) => {
					if (!O.current) return;
					let s = Math.min(1, Math.max(0, (a - i - r) / n));
					_e(e + Math.round((1 - (1 - s) ** 2) * (t - e))), s < 1 && (y.current = requestAnimationFrame(o));
				};
				y.current = requestAnimationFrame(o);
			}
			if (s.runs.length) {
				let e = s.jackpot || !c && o.end || g >= Math.max(12, Ie * 6);
				if (At(s.runs.length, e), (!c || s.jackpot) && St(!c && o.end ? `complete` : !c && s.unlocked ? `overdrive` : s.jackpot ? `jackpot` : `win`), !a) {
					let t = {
						big: e,
						jackpot: s.jackpot,
						lines: s.runs.length,
						card: !!c
					};
					se(Ze(t, Ee.current)), !c && !e && t.lines === 1 && Ee.current++;
				}
				let t = k.current.querySelector(`.portrait`);
				e && tn(t, 38, !0), requestAnimationFrame(() => {
					O.current && (nn(), an(t, e));
				});
			} else se(null);
			_(o.balance - s.win, u, 690, 170), s.jackpot && (await i(3650), ue(g), requestAnimationFrame(() => tn(document.getElementById(`rim`), 54, !0)));
			let v = s.jackpot ? 6300 : 4480;
			if (c) {
				let e = s.jackpot ? 6e3 : s.runs.length ? 4050 : 3170;
				if (await i(e), !O.current || (ue(null), _e(u), ye(c), a || se(c.complete || o.end ? `complete` : `card`), jt(), await i(e + 660), !O.current) || (Se(!1), St(o.end ? `complete` : s.unlocked ? `overdrive` : `card`), At(2, !0), _(u, o.balance, 810, 50), tn(k.current.querySelector(`.reveal`), c.complete ? 70 : 36, !0), an(k.current.querySelector(`.portrait`), !0), await i(e + 2610), !O.current)) return;
				rn(k.current), await i(e + 3320), ye(null);
			} else await i(v);
			o.ready > Date.now() && await We(Math.min(4600, o.ready - Date.now() + 10)), cancelAnimationFrame(y.current), _e(o.balance), o.end && (q.current = !1, bank.over()), o.end && n ? (t(fresh()), _e(0), Je(`Practice complete • 400`)) : o.end ? (d(`complete`), tn(k.current, 100)) : s.bust ? (d(`zero`), h(1), x(`stake`, 1)) : s.unlocked ? d(`overdrive`) : o.power && d(`mix`);
		} catch {
			_e(e.balance), d(`error`);
		} finally {
			C(null), re(`ready`), ue(null), ye(null), Se(!1), se(null), De.current = !1, he(Date.now());
		}
	}
	return jsxs(Fragment, { children: [
		c && jsx(ne, {
			loading: o,
			finished: () => l(!1)
		}),
		jsxs(`main`, {
			ref: k,
			"aria-label": `Candy Cartel`,
			inert: c || void 0,
			children: [jsx(cn, {
				cheer: w === `result` && e.last?.runs.length && !ve && !ce ? e.last.jackpot ? `Jackpot!` : e.last.runs.length >= 3 ? `Sugar rush!` : e.last.runs.length === 2 ? `Double hit!` : e.last.win >= 12 ? `Big win!` : `Sweet!` : ``,
				cards: we,
				busy: Me,
				openAlbum: () => et(`album`),
				state: e,
				visible: ge,
				banked: Ne.total,
				spin: je,
				pose: oe,
				sound: g,
				help: () => et(`help`),
				mute: $e,
				replay: Qe,
				practice: n
			}), jsxs(`section`, {
				className: `machine`,
				"aria-label": `Slot machine`,
				children: [
					jsx(Oe, {
						celebrate: w === `result`,
						state: te || e,
						spin: je,
						stops: ie,
						showHits: !je
					}),
					jsxs(`div`, {
						className: `controls`,
						children: [
							jsx(`div`, {
								className: `notice` + (!je && e.last?.win ? ` lit` : ``),
								role: `status`,
								"aria-live": `polite`,
								children: Ge
							}),
							jsx(`div`, {
								className: `meter-wrap`,
								children: jsxs(`div`, {
									className: `meter` + (Re ? ` full` : ``),
									role: `meter`,
									"aria-label": `Wild remix charge`,
									"aria-valuemin": `0`,
									"aria-valuemax": `5`,
									"aria-valuenow": e.fire,
									children: [[
										1,
										2,
										3,
										4,
										5
									].map((t) => jsx(`span`, { className: e.fire >= t ? `filled` : `` }, t)), jsx(`div`, {
										className: `sweet`,
										children: jsx(Te, { id: 7 })
									})]
								})
							}),
							jsxs(`div`, {
								className: `buttons`,
								children: [
									jsxs(`button`, {
										id: `balance`,
										className: `readout`,
										onClick: () => et(`wallet`),
										disabled: Me,
										"aria-label": `Balance, ` + ge + ` points. Open history`,
										children: [jsx(`span`, { children: n ? `Practice` : `Balance` }), jsx(`b`, { children: ge })]
									}),
									jsxs(`button`, {
										ref: ke,
										id: `spin`,
										className: je ? `rolling` : ``,
										onClick: rt,
										disabled: !!(Me || o || !Fe && Ve),
										"aria-label": Fe ? `View your result` : e.power && !f ? `Pick a power` : Ie ? `Spin for ` + Ie + (Ie === 1 ? ` point` : ` points`) : `Spin free`,
										children: [jsx(`strong`, {
											className: ze.length > 4 ? `long` : ``,
											children: ze
										}), jsx(`span`, { children: Be })]
									}),
									jsxs(`button`, {
										className: `readout`,
										onClick: () => et(`pays`),
										disabled: Me,
										"aria-label": `Last win and payout table`,
										children: [jsx(`span`, { children: `Last win` }), jsx(`b`, { children: je ? `–` : un(D) })]
									})
								]
							}),
							jsxs(`div`, {
								className: `bets`,
								role: `group`,
								"aria-label": `Bet per spin`,
								children: [jsx(`b`, { children: `Bet` }), BETS.map((t) => jsx(`button`, {
									"aria-pressed": (e.paid ? Ie : m) === t,
									disabled: !!(Fe || Me || e.paid && e.balance < t),
									onClick: () => nt(t),
									children: t
								}, t))]
							}),
							jsxs(`div`, {
								className: `foot`,
								children: [jsxs(`span`, {
									className: `level`,
									children: [
										`Lv `,
										on(e),
										` `,
										jsx(sn, { state: e })
									]
								}), n ? jsx(`button`, {
									onClick: tt,
									disabled: Me,
									children: `Leave practice`
								}) : Fe ? jsxs(`button`, {
									onClick: () => et(`complete`),
									children: [`Next in `, jsx(qe, {
										time: me,
										end: e.end
									})]
								}) : jsxs(`button`, {
									className: `target`,
									onClick: () => et(`help`),
									disabled: Me,
									children: [jsx(Te, { id: 7 }), e.paid ? e.balance + ` / 400 pts` : `Overdrive at 100`]
								})]
							})
						]
					}),
					ve && jsx(le, {
						card: ve,
						count: Ce.length
					}),
					ce !== null && jsxs(`div`, {
						className: `jackpot`,
						role: `status`,
						onClick: () => ue(null),
						children: [
							jsx(`div`, { className: `halo` }),
							jsx(`h2`, { children: `Candy Jackpot` }),
							jsx(`div`, {
								className: `gum`,
								children: jsx(Te, { id: 6 })
							}),
							jsxs(`strong`, { children: [
								`+`,
								ce,
								` pts`
							] })
						]
					})
				]
			})]
		}),
		u && !c && jsx(Ye, {
			name: u,
			state: e,
			banked: Ne,
			practice: n,
			time: me,
			open: d,
			close: () => d(``),
			choose: (e) => {
				p(e), d(``), Dt();
			},
			leave: tt,
			tryAgain: () => {
				d(``), Xe(!0);
			},
			watch: Qe,
			why: V
		}, u)
	] });
}
function fn() {
	return jsx(dn, {});
}
createRoot(document.getElementById(`root`)).render(jsx(fn, {}));
