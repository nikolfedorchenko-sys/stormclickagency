// usage: node analyze.js <datadir> <shard> <nshards> <out>
const fs=require('fs'),path=require('path');
const {Chess}=require('chess.js');
const init=require('stockfish/src/stockfish-nnue-16-single.js');
const [,,dir,shard,nsh,out]=process.argv; const ME='mykola6977';
let games=[];
for(const f of fs.readdirSync(dir).filter(f=>/^g_.*\.json$/.test(f)).sort()) games.push(...(JSON.parse(fs.readFileSync(path.join(dir,f))).games||[]));
games=games.filter(g=>g.time_class==='rapid'&&g.rules==='chess'&&g.pgn).filter((g,i)=>i%nsh==shard);
init()().then(async sf=>{
  let resolver=null,last=null;
  sf.addMessageListener(l=>{
    if(l.startsWith('info')&&l.includes(' score ')){const m=l.match(/score (cp|mate) (-?\d+)/);const pv=l.match(/ pv (\S+)/);if(m)last={t:m[1],v:+m[2],pv:pv?pv[1]:null};}
    else if(l.startsWith('bestmove')&&resolver){const r=resolver;resolver=null;r({...(last||{t:'cp',v:0}),best:l.split(' ')[1]});}
  });
  const evalFen=fen=>new Promise(res=>{last=null;resolver=res;sf.onCustomMessage('position fen '+fen);sf.onCustomMessage('go depth 10');});
  sf.onCustomMessage('uci');sf.onCustomMessage('setoption name Hash value 32');
  const res=[];
  for(const g of games){
    try{
      const c=new Chess();c.loadPgn(g.pgn);
      const hist=c.history({verbose:true});const comments=c.getComments?c.getComments():[];
      const clk={};for(const cm of comments){const m=(cm.comment||'').match(/%clk (\d+):(\d+):(\d+(?:\.\d+)?)/);if(m)clk[cm.fen]=(+m[1])*3600+(+m[2])*60+(+m[3]);}
      const plies=[];
      const b=new Chess();
      for(let i=0;i<=hist.length;i++){
        const fen=b.fen();let e;
        if(b.isCheckmate())e={t:'mate',v:0,best:null};else if(b.isDraw()||b.isStalemate())e={t:'cp',v:0,best:null};else e=await evalFen(fen);
        // normalise to white POV
        const sgn=b.turn()==='w'?1:-1;
        plies.push({fen,t:e.t,v:e.v*sgn,mateSide:e.t==='mate'&&e.v===0?(b.turn()==='w'?-1:1):0,best:e.best,clk:clk[fen]??null,san:i<hist.length?hist[i].san:null,uci:i<hist.length?hist[i].from+hist[i].to+(hist[i].promotion||''):null});
        if(i<hist.length)b.move(hist[i].san);
      }
      const col=g.white.username.toLowerCase()===ME?'w':'b';
      res.push({url:g.url,end:g.end_time,col,myRes:g[col==='w'?'white':'black'].result,opRes:g[col==='w'?'black':'white'].result,myR:g[col==='w'?'white':'black'].rating,opR:g[col==='w'?'black':'white'].rating,tc:g.time_control,eco:(g.pgn.match(/\[ECOUrl "[^"]*\/openings\/([^"]+)"/)||[])[1]||null,plies});
    }catch(e){console.error('ERR',g.url,e.message)}
    fs.writeFileSync(out,JSON.stringify(res));
  }
  console.log('done',shard,res.length);process.exit(0);
});
