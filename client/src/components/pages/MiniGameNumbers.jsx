import { useState } from 'react'
import config from '../../config'
import { miniGame, tilePicture } from '../../data/gameTiles'
import { beforeText, count, hourSpan, periodName, playedTime, rangeText, share, shortDay } from '../../roomNumbers'
import { useNumbers, useOpenPlayer } from '../../useNumbers'
import { Card, Change, Controls, Glyph, TrendChart } from '../ui/AnalyticsParts'
import { Icon } from '../ui/Icon'
import { Popup } from '../ui/Popup'
import { TierPicture } from '../ui/TierPicture'

// Our own mini games in numbers, only for the grandmaster (server/miniGameNumbers.js): which is
// played most, by how many, when, for how long, and by whom.
const TILES = [['games', 'plays', 'Games Played', count], ['active', 'players', 'Players', count], ['time', 'seconds', 'Time Played', playedTime], ['points', 'points', 'Points Won', count]]
const SMALL = [['average', 'perPlayer', 'Games a Player', count], ['time', 'averageSeconds', 'Avg. Game', playedTime], ['games', 'practice', 'For Practice', count], ['redeemed', 'claimed', 'Points Claimed', count]]
const PLAYERS_SHOWN = 5
const games = (value) => `${count(value)} ${value === 1 ? 'game' : 'games'}`

function Ranking({ list, total, before }) {
  return (
    <ol className="an-games">
      {list.map((game, index) => (
        <li key={game.id}>
          <b className={`an-place${game.plays && index < 3 ? ` is-${index + 1}` : ''}`}>{index + 1}</b>
          {miniGame(game.id) ? <img {...tilePicture(game.id)} sizes="72px" alt="" /> : <span className="an-game-gone"><Glyph name="games" /></span>}
          <div className="an-game-name"><strong>{game.name}</strong><span>{share(game.plays, total)} of all games</span></div>
          <div className="an-game-plays"><strong>{count(game.plays)}</strong><span>{game.plays === 1 ? 'game' : 'games'} {game.plays > 0 && <Change change={game.change} before={before} bare />}</span></div>
          <i className="an-bar" aria-hidden="true"><i style={{ width: `${total ? (game.plays / total) * 100 : 0}%` }} /></i>
          <dl>
            <div><dt>Players</dt><dd>{count(game.players)}</dd></div>
            <div><dt>Avg. game</dt><dd>{playedTime(game.averageSeconds)}</dd></div>
            <div><dt>Points won</dt><dd>{count(game.points)}</dd></div>
            <div><dt>Practice</dt><dd>{count(game.practice)}</dd></div>
          </dl>
        </li>
      ))}
    </ol>
  )
}

// How many games were started in each hour of the day.
function Hours({ clock }) {
  const [picked, setPicked] = useState(null)
  const most = Math.max(...clock)
  const shown = picked ?? clock.indexOf(most)
  return (
    <div className="an-hours">
      <p role="status"><span>{picked === null ? 'Busiest hour' : 'Games started'}</span><strong>{hourSpan(shown)}</strong><em>{games(clock[shown])}</em></p>
      <div onPointerLeave={(event) => { if (event.pointerType === 'mouse') setPicked(null) }}>
        {clock.map((value, hour) => (
          <button key={hour} type="button" className={hour === shown ? 'is-picked' : undefined} aria-label={`${hourSpan(hour)}: ${games(value)}`}
            onPointerEnter={() => setPicked(hour)} onFocus={() => setPicked(hour)} onBlur={() => setPicked(null)}><i style={{ height: `${value ? Math.max(3, (value / most) * 100) : 0}%` }} /></button>
        ))}
      </div>
      <p className="an-hours-names" aria-hidden="true"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span></p>
    </div>
  )
}

function Players({ list, onOpen }) {
  return (
    <ol className="an-spenders">
      {list.map((row, index) => {
        const inside = (
          <>
            <b className={`an-place${index < 3 ? ` is-${index + 1}` : ''}`}>{index + 1}</b>
            <span className="an-medal"><TierPicture tier={row.tier} /></span>
            <span className="an-who"><strong>{row.name}</strong><span><small>Mostly {row.favorite}</small></span></span>
            <span className="an-sum"><strong>{games(row.plays)}</strong><small>{playedTime(row.seconds || null)}<span className="an-sum-points"> · {count(row.points)} pts</span></small></span>
            {row.phone ? <Icon name="chevron" className="an-go" /> : <span className="an-go" />}
          </>
        )
        return <li key={`${index}-${row.name}`}>{row.phone ? <button type="button" onClick={() => onOpen(row.phone)}>{inside}</button> : <div>{inside}</div>}</li>
      })}
    </ol>
  )
}

export function MiniGameNumbers({ chosen }) {
  const { data, error, loading } = useNumbers(config.REST_API.MiniGameNumbers, chosen)
  const [game, setGame] = useState('all')
  const [viewing, setViewing] = useState(false)
  const openPlayer = useOpenPlayer()
  const before = data ? beforeText(data.period) : ''
  const trend = data?.trends[game] || data?.trends.all
  const name = data?.games.find((item) => item.id === game)?.name || 'All games'
  const total = data?.totals.plays.value
  return (
    <>
      <Controls {...chosen} data={data} />
      {error && <div className="status-banner error" role="alert">{error}</div>}
      {!data ? !error && <p className="gc-muted">Loading…</p> : (
        <div className={`an-body${loading ? ' is-loading' : ''}`} aria-busy={loading}>
          <p className="an-period"><b>{rangeText(data.period)}</b> <span>compared with {before}</span></p>
          <dl className="an-tiles">
            {TILES.map(([glyph, key, label, write]) => (
              <div key={key}><Glyph name={glyph} /><dt>{label}</dt><dd><strong>{write(data.totals[key].value)}</strong><Change change={data.totals[key].change} before={before} /></dd></div>
            ))}
          </dl>
          <dl className="an-tiles is-small">
            {SMALL.map(([glyph, key, label, write]) => <div key={key}><Glyph name={glyph} /><dt>{label}</dt><dd><strong>{write(data.small[key])}</strong></dd></div>)}
          </dl>
          {data.small.timed < total && <p className="an-untimed"><Icon name="info" />Time Played and Avg. Game come from {games(data.small.timed)}. The other {count(total - data.small.timed)} were played before the app measured time.</p>}
          <div className="an-cards">
            <Card glyph="trophy" title="Most Played Games" note={periodName(data.period)} className="is-wide"><Ranking list={data.games} total={total} before={before} /></Card>
            <Card glyph="average" title="Games Played" className="is-trend">
              <div className="an-picks" role="group" aria-label="Game in the chart">
                {[{ id: 'all', name: 'All' }, ...data.games].map((item) => <button key={item.id} type="button" aria-pressed={game === item.id} onClick={() => setGame(item.id)}>{item.name}</button>)}
              </div>
              <TrendChart trend={trend} write={games} axis={(value) => (Number.isInteger(value) ? count(value) : '')} label={`${name} played, ${rangeText(data.period)}. Use the left and right arrow keys to read it.`} />
            </Card>
            <Card glyph="time" title="When They Play" note="US Eastern">{total ? <Hours clock={data.clock} /> : <p className="gc-muted">No games in these days.</p>}</Card>
            <Card glyph="active" title="Top Players" note={periodName(data.period)} className="is-wide" onViewAll={data.players.length > PLAYERS_SHOWN ? () => setViewing(true) : undefined}>
              {data.players.length ? <Players list={data.players.slice(0, PLAYERS_SHOWN)} onOpen={openPlayer} /> : <p className="gc-muted">No games in these days.</p>}
            </Card>
          </div>
          <details className="an-help">
            <summary><Icon name="info" />What the numbers mean</summary>
            <ul>
              <li><b>Games Played</b>: every start of a game. In Perk Pop every level is one game.</li>
              <li><b>Time Played</b>: only while the game is running and on the screen.</li>
              <li><b>For Practice</b>: games that could give no points, because the meter was full, the level had already given its point, or free rewards were still locked.</li>
              <li><b>Points Won</b>: points that went into the weekly meter. <b>Points Claimed</b>: points that went into the balance.</li>
              {data.since && <li>Time and practice games are counted since {shortDay(data.since, true)}. Before that, only games for points were counted.</li>}
              <li>Days run from midnight to midnight, US Eastern. All game rooms with mini games are counted together.</li>
            </ul>
          </details>
        </div>
      )}
      {viewing && data && (
        <Popup className="an-popup" labelledBy="an-popup-title" onClose={() => setViewing(false)}>
          <h2 id="an-popup-title">Top Players</h2>
          <p className="an-popup-note">{rangeText(data.period)}</p>
          <Players list={data.players} onOpen={openPlayer} />
        </Popup>
      )}
    </>
  )
}
