import { useEffect, useState } from 'react'
import config from '../../config'
import { count, onlineFor } from '../../roomNumbers'
import { staffToken } from '../../staffRole'
import { Card } from './AnalyticsParts'
import { Popup } from './Popup'
import { TierPicture } from './TierPicture'

const EVERY_MS = 15000
const SHOWN = 8

function People({ list, manyRooms, onOpen }) {
  return (
    <ul className="an-online">
      {list.map((player) => {
        const inside = <><TierPicture tier={player.tier} /><span><strong>{player.name}</strong><small>{onlineFor(player.seconds)}</small>{manyRooms && <small>{player.room}</small>}</span></>
        // Players of other game rooms have no player page to open here.
        return <li key={player.key}>{player.phone ? <button type="button" onClick={() => onOpen(player.phone)}>{inside}</button> : <div>{inside}</div>}</li>
      })}
    </ul>
  )
}

// Who has the app open at this moment (server/onlinePlayers.js). It looks again by itself, whatever days are chosen.
export function OnlineNow({ room, onOpen }) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [all, setAll] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const load = () => {
      if (document.hidden) return
      fetch(`${config.REST_API.RoomNumbers}/online?room=${room}`, { cache: 'no-store', signal: controller.signal, headers: { Authorization: `Bearer ${staffToken()}` } })
        .then(async (response) => { if (!response.ok) throw new Error(); setData(await response.json()); setFailed(false) })
        .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    }
    load()
    const timer = setInterval(load, EVERY_MS)
    document.addEventListener('visibilitychange', load)
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [room])
  const manyRooms = room === 'all'
  return (
    <Card glyph="active" title="Online Now" className="is-online" onViewAll={data?.players.length > SHOWN ? () => setAll(true) : undefined}
      side={<p className="an-live"><i aria-hidden="true" /><strong>{data ? count(data.online) : '–'}</strong></p>}>
      {failed && !data ? <p className="gc-muted">Unable to load who is online. It tries again by itself.</p>
        : !data ? <p className="gc-muted">Loading…</p>
          : data.players.length === 0 ? <p className="gc-muted">No player has the app open right now.</p>
            : <People list={data.players.slice(0, SHOWN)} manyRooms={manyRooms} onOpen={onOpen} />}
      {all && data && (
        <Popup className="an-popup" labelledBy="an-online-title" onClose={() => setAll(false)}>
          <h2 id="an-online-title">Online Now</h2>
          <p className="an-popup-note">{count(data.online)} {data.online === 1 ? 'player has' : 'players have'} the app open</p>
          <People list={data.players} manyRooms={manyRooms} onOpen={onOpen} />
        </Popup>
      )}
    </Card>
  )
}
