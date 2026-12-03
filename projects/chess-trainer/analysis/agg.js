const fs=require('fs');const {Chess}=require('chess.js');
let G=[];for(const s of [0,1,2,3])G.push(...JSON.parse(fs.readFileSync(`out_${s}.json`)));
G.sort((a,b)=>a.end-b.end);
const wp=p=>{ if(p.t==='mate'){ if(p.v===0) return p.mateSide>0?1:0; return p.v>0?1:0;} return 1/(1+Math.exp(-0.00368208*p.v));};
const val={p:1,n:3,b:3,r:5,q:9,k:0};
const phase=(fen,ply)=>{const b=fen.split(' ')[0];let m=0,q=0;for(const ch of b){const l=ch.toLowerCase();if('nbrq'.includes(l)){m+=val[l];if(l==='q')q++}}
  if(ply<20&&m>=56)return 'дебют (до 10 ходу)'; if(m<=26||(q===0&&m<=32))return 'ендшпіль'; return 'мітельшпіль';};
const S={games:G.length,bl:{},mist:{},blByType:{},phasePl:{},firstBl:{},lowClock:{bl:0,pl:0},okClock:{bl:0,pl:0},missed:0,oppBl:0,won:{conv:0,total:0},lostFrom:{},mateMiss:0,examples:[]};
let myMoves=0,acpl=0;const perGame=[];
for(const g of G){
  const me=g.col;const out=g.myRes==='win'?'win':(g.opRes==='win'?'loss':'draw');
  let first=null,nb=0,maxAdv=0,oppBl=0;
  for(let i=0;i<g.plies.length-1;i++){
    const p=g.plies[i],n=g.plies[i+1];const mover=p.fen.split(' ')[1];
    const w0=wp(p),w1=wp(n);const mine=mover===me;
    const before=me==='w'?w0:1-w0, after=me==='w'?w1:1-w1;
    if(mine){
      myMoves++;const ph=phase(p.fen,i);S.phasePl[ph]=(S.phasePl[ph]||0)+1;
      const drop=before-after;
      const lowc=p.clk!=null&&false;
      const myclk=g.plies[i+1].clk; // clock after my move
      const low=myclk!=null&&myclk<60;
      (low?S.lowClock:S.okClock).pl++;
      if(before>maxAdv)maxAdv=before;
      if(drop>=0.2){nb++;S.bl[ph]=(S.bl[ph]||0)+1;(low?S.lowClock:S.okClock).bl++;
        if(first===null)first=ph;
        // type
        let type='позиційна/розрахунок';
        const b=new Chess(n.fen);
        if(n.t==='mate'&&((me==='w'&&n.v<0)||(me==='b'&&n.v>0)))type='пропустив мат';
        else if(n.best){const mv=b.moves({verbose:true}).find(m=>m.from+m.to+(m.promotion||'')===n.best);
          if(mv&&mv.captured){ // is captured piece just moved?
            const movedTo=p.uci.slice(2,4); type= mv.to===movedTo?'поставив фігуру під бій':'лишив фігуру/пішака без захисту';}
          else if(p.best&&p.best!==p.uci){const b0=new Chess(p.fen);const bm=b0.moves({verbose:true}).find(m=>m.from+m.to+(m.promotion||'')===p.best);
            if(bm&&(bm.captured||before>0.75&&drop>0.25)) type= bm.captured?'не взяв те, що висіло':'упустив виграш';
            else if(mv&&(mv.san.includes('+')))type='пропустив тактику з шахом';
            else type='пропустив тактичний удар';}
        }
        S.blByType[type]=(S.blByType[type]||0)+1;
        if(S.examples.length<400)S.examples.push({url:g.url,move:Math.floor(i/2)+1,san:p.san,type,ph,drop:+drop.toFixed(2),fen:p.fen,best:p.best});
      } else if(drop>=0.1){S.mist[ph]=(S.mist[ph]||0)+1}
    } else {
      const drop=(1-before)-(1-after); // opp perspective: opp wp before - after
      if(-(before-after)>=0.2){S.oppBl++;oppBl++;
        // did I punish? look at my reply
        const nn=g.plies[i+2]; if(nn){const a2=me==='w'?wp(nn):1-wp(nn); if(after-a2>=0.15)S.missed++;}
      }
    }
  }
  S.firstBl[first||'без зівків']=(S.firstBl[first||'без зівків']||0)+1;
  if(maxAdv>=0.85){S.won.total++;if(out==='win')S.won.conv++;}
  perGame.push({out,nb,maxAdv,plies:g.plies.length,end:g.end,myR:g.myR,opR:g.opR,eco:g.eco,col:g.col,res:g.myRes,opRes:g.opRes});
}
S.myMoves=myMoves;
S.blPerGame=(Object.values(S.bl).reduce((a,b)=>a+b,0)/G.length).toFixed(2);
S.rate={};for(const k in S.phasePl)S.rate[k]=((S.bl[k]||0)/S.phasePl[k]*100).toFixed(1)+'% ходів – зівок';
S.lowClockRate=(S.lowClock.bl/S.lowClock.pl*100).toFixed(1); S.okClockRate=(S.okClock.bl/S.okClock.pl*100).toFixed(1);
S.lossWith0=perGame.filter(g=>g.out==='loss'&&g.nb===0).length;
S.lossesFromWinning=perGame.filter(g=>g.out==='loss'&&g.maxAdv>=0.85).length;
S.drawsFromWinning=perGame.filter(g=>g.out==='draw'&&g.maxAdv>=0.85).length;
S.losses=perGame.filter(g=>g.out==='loss').length;
// opening outcome: my win prob at ply 20
const op={};for(const g of G){const p=g.plies[Math.min(20,g.plies.length-1)];const w=g.col==='w'?wp(p):1-wp(p);const k=g.col;op[k]=op[k]||{n:0,bad:0,good:0,sum:0};op[k].n++;op[k].sum+=w;if(w<0.35)op[k].bad++;if(w>0.65)op[k].good++;}
S.after10=op;
// rating by opp bucket
const ex=S.examples;delete S.examples;
console.log(JSON.stringify(S,null,1));
// first moves repertoire
const rep={};for(const g of G){const m=g.plies.slice(0,g.col==='w'?1:2).map(p=>p.san).join(' ');rep[g.col+': '+m]=(rep[g.col+': '+m]||0)+1}
console.log(Object.entries(rep).sort((a,b)=>b[1]-a[1]).slice(0,14));
const rep2={};for(const g of G){const m=g.plies.slice(0,6).map(p=>p.san).join(' ');const o=g.myRes==='win'?'W':(g.opRes==='win'?'L':'D');rep2[g.col+': '+m]=(rep2[g.col+': '+m]||'')+o}
console.log(Object.entries(rep2).sort((a,b)=>b[1].length-a[1].length).slice(0,16));
fs.writeFileSync('examples.json',JSON.stringify(ex));
// time usage
let tl=[];for(const g of G){const mine=g.plies.filter((p,i)=>i>0&&g.plies[i-1].fen.split(' ')[1]===g.col&&p.clk!=null);if(mine.length)tl.push({left:mine[mine.length-1].clk,n:mine.length,at15:mine[Math.min(14,mine.length-1)].clk})}
const med=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
console.log('median clock left at end',med(tl.map(t=>t.left)),'at move15',med(tl.map(t=>t.at15)),'games ending <30s',tl.filter(t=>t.left<30).length,'games ending >300s left',tl.filter(t=>t.left>300).length);
