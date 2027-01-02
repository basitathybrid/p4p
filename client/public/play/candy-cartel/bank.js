// Where the balance comes from. In the app a finished round gives Play4Perks points once a day (points-game.js):
// then `prize()` is that game. Otherwise, and when nothing can be won now, the game is played for practice.
import {pointsGame,freeGame} from './points-game.js'

const app=globalThis.P4PPoints
let game=null,prize=null,version=0,lasting=true
let storage
try{storage=window.localStorage}catch{}
const practise=message=>{prize=null;game=freeGame({storage});return message}
async function begin(){
  if(!app?.inApp)return practise('')
  const answer=await pointsGame({app,storage})
  if(!answer.step)return practise(answer.message)
  prize=answer;game=answer.step
  return ''
}
export const bank={
  prize:()=>prize,
  gift:()=>prize.prize+' free points',
  lasting:()=>lasting,
  // Without a bet it only tells the balance. `practice` in the answer says why no points can be won.
  async ask(bet=null,power=null){
    let practice=game?'':await begin()
    let answer=await game(bet===null?{action:'open'}:{action:'spin',version,bet,power})
    if(answer.practice){practice=practise(answer.message);answer=await game({action:'open'})}
    version=answer.version
    lasting=answer.persistent!==false
    return {...answer,...(practice&&{practice})}
  },
  // For the grandmaster's numbers: a round that is not for points is only counted.
  playing:practice=>{if(!prize||practice)app?.start()},
  over:()=>app?.over(),
}
