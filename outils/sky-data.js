// outils/sky-data.js : construit vendor/sky-data.js (carte du ciel) à partir des données de d3-celestial
// (BSD 3-Clause, Olaf Frohn ; étoiles du catalogue HYG). À relancer seulement pour changer les données.
// 1. Télécharger dans un dossier vide, depuis https://cdn.jsdelivr.net/npm/d3-celestial@0.7.35/data/ :
//    stars.6.json, starnames.json, constellations.json, constellations.lines.json, messier.json,
//    dsos.14.json, dsonames.json, milkyway.json, stars.8.json
//    et, depuis https://raw.githubusercontent.com/Stellarium/stellarium/master/skycultures/modern/index.json,
//    les figures habituelles des constellations (Stellarium, CC BY-SA 4.0), enregistrées sous stellarium-modern.json
// 2. node outils/sky-data.js <dossier> vendor/sky-data.js
// Garde : étoiles jusqu'à la magnitude 6, noms français, tracés des constellations, Messier, NGC (nommés ou
// jusqu'à la magnitude 12) et IC nommés, contour de la Voie lactée simplifié, figures habituelles (Stellarium) :
// `figures` (habituelles) et `lines` (tracé détaillé de d3-celestial, proche de Sky & Telescope).
// Les rares étoiles d'une figure plus faibles que 6 sont ajoutées au catalogue à la magnitude 6 (sinon introuvables).
const fs=require('fs');const SRC=process.argv[2],OUT=process.argv[3];const J=f=>JSON.parse(fs.readFileSync(SRC+'/'+f,'utf8'));
const r2=n=>Math.round(n*100)/100, r1=n=>Math.round(n*10)/10;
const ra=l=>{let a=l<0?l+360:l;return r2(a>=360?a-360:a)};
const stars=J('stars.6.json').features;const sn=J('starnames.json');
const flat=[];const named=[];
stars.sort((a,b)=>a.properties.mag-b.properties.mag).forEach(f=>{const [l,d]=f.geometry.coordinates;const m=f.properties.mag;if(m>6.05)return;
  flat.push(ra(l),r2(d),r2(m));
  const n=sn[f.id];if(n){const name=(n.fr||n.name||'').trim();const desig=n.desig&&n.c&&n.bayer?n.desig+' '+n.c:(n.flam&&n.c?n.flam+' '+n.c:'');
    const alt=(n.name||'').trim();if(name)named.push([ra(l),r2(d),r2(m),name,desig].concat(alt&&alt!==name?[alt]:[]));}});
const cons=J('constellations.json').features.map(f=>[f.id,f.properties.fr||f.properties.name,ra(f.geometry.coordinates[0]),r2(f.geometry.coordinates[1]),Number(f.properties.rank)||3]);
const lines={};J('constellations.lines.json').features.forEach(f=>{lines[f.id]=f.geometry.coordinates.map(line=>line.flatMap(([l,d])=>[ra(l),r2(d)]))});
const FR={M1:'Nébuleuse du Crabe',M8:'Nébuleuse de la Lagune',M11:'Amas du Canard sauvage',M13:"Grand amas d'Hercule",M16:"Nébuleuse de l'Aigle",M17:'Nébuleuse Oméga',M20:'Nébuleuse Trifide',M24:'Nuage stellaire du Sagittaire',M27:'Nébuleuse de l’Haltère',M31:"Galaxie d'Andromède",M32:'Galaxie M32',M33:'Galaxie du Triangle',M42:"Grande nébuleuse d'Orion",M43:'Nébuleuse de De Mairan',M44:'Amas de la Crèche',M45:'Les Pléiades',M51:'Galaxie du Tourbillon',M57:"Nébuleuse de l'Anneau",M63:'Galaxie du Tournesol',M64:"Galaxie de l'Œil noir",M74:'Galaxie fantôme',M76:'Petite Haltère',M78:'Nébuleuse M78',M81:'Galaxie de Bode',M82:'Galaxie du Cigare',M83:'Galaxie du Moulinet austral',M87:'Virgo A',M97:'Nébuleuse du Hibou',M101:'Galaxie du Moulinet',M104:'Galaxie du Sombrero',M110:'Galaxie M110',M7:'Amas de Ptolémée',M6:'Amas du Papillon',M35:'Amas M35',M22:'Amas M22',M4:'Amas M4',M3:'Amas M3',M5:'Amas M5',M15:'Amas M15',M92:'Amas M92',M39:'Amas M39',M41:'Amas M41',M47:'Amas M47',M48:'Amas M48',M50:'Amas M50',M67:'Amas M67',M93:'Amas M93',M103:'Amas M103',M52:'Amas M52',M34:'Amas M34',M36:'Amas M36',M37:'Amas M37',M38:'Amas M38',M23:'Amas M23',M25:'Amas M25',M21:'Amas M21',M18:'Amas M18',M26:'Amas M26',M29:'Amas M29',M46:'Amas M46',M106:'Galaxie M106',M94:'Galaxie M94',M77:'Galaxie M77',M49:'Galaxie M49',M60:'Galaxie M60',M86:'Galaxie M86',M84:'Galaxie M84'};
const TYPE={gc:'amas globulaire',oc:'amas ouvert',pn:'nébuleuse planétaire',en:'nébuleuse',bn:'nébuleuse',rn:'nébuleuse',dn:'nébuleuse sombre',sfr:'nébuleuse',snr:'rémanent de supernova',gg:'galaxie',g:'galaxie',s:'galaxie spirale',s0:'galaxie lenticulaire',sd:'galaxie',i:'galaxie irrégulière',e:'galaxie elliptique'};
const dn=J('dsonames.json');const dnFr=k=>dn[k]?(dn[k].fr||dn[k].name||'').trim():'';
const messierDesig=new Set();
const dso=J('messier.json').features.map(f=>{const id=f.id;const p=f.properties;const t=TYPE[p.type]||'objet';(p.desig||'').split(/[,;]/).forEach(d=>messierDesig.add(d.trim()));
  return [id,FR[id]||dnFr(p.desig)||(id+' ('+t+')'),ra(f.geometry.coordinates[0]),r2(f.geometry.coordinates[1]),Number.isFinite(p.mag)?r1(p.mag):null,t,'M']});
// Catalogue NGC (et IC nommés) : objets nommés, ou NGC jusqu'à la magnitude 12 ; sans les doublons de Messier
J('dsos.14.json').features.forEach(f=>{const p=f.properties;const id=(p.desig||f.id||'').trim();if(!/^(NGC|IC) \d/.test(id)||messierDesig.has(id))return;
  const mag=parseFloat(p.mag);const name=dnFr(id);const okMag=Number.isFinite(mag)&&mag<900&&mag<=12&&/^NGC/.test(id);if(!name&&!okMag)return;
  const t=TYPE[p.type]||'objet';dso.push([id,name,ra(f.geometry.coordinates[0]),r2(f.geometry.coordinates[1]),Number.isFinite(mag)&&mag<900?r1(mag):null,t,'N'])});
// Voie lactée : contour extérieur, un point tous les 1,5° environ
const dist=(a,b)=>{const R=Math.PI/180;const c=Math.sin(a[1]*R)*Math.sin(b[1]*R)+Math.cos(a[1]*R)*Math.cos(b[1]*R)*Math.cos((a[0]-b[0])*R);return Math.acos(Math.min(1,Math.max(-1,c)))/R};
const mwf=J('milkyway.json').features;const mw=[];['ol1','ol2'].forEach(id=>{const f=mwf.find(x=>x.id===id);if(!f)return;f.geometry.coordinates.forEach(ring=>{const out=[];let last=null;ring.forEach(pt=>{if(!last||dist(last,pt)>=1.5){out.push(pt);last=pt}});if(out.length>8)mw.push({l:id==='ol1'?1:2,p:out.flatMap(([l,d])=>[r1(l<0?l+360:l),r1(d)])})})});
// Figures habituelles (Stellarium « modern ») : numéros Hipparcos → positions (stars.8.json)
let figures=null,source='d3-celestial 0.7.35 (BSD 3-Clause, Olaf Frohn) ; étoiles : catalogue HYG';
if(fs.existsSync(SRC+'/stellarium-modern.json')){
  const hip={};J('stars.8.json').features.forEach(f=>{hip[f.id]=f});
  const have=new Set();for(let i=0;i<flat.length;i+=3)have.add(flat[i]+','+flat[i+1]);
  const extra=[];figures={};
  J('stellarium-modern.json').constellations.forEach(c=>{const id=c.id.split(' ').pop();
    figures[id]=c.lines.map(l=>l.flatMap(h=>{const f=hip[h];if(!f)throw new Error('Étoile HIP '+h+' introuvable ('+id+')');const [lo,d]=f.geometry.coordinates;const p=[ra(lo),r2(d)];
      if(!have.has(p.join())){have.add(p.join());extra.push([p[0],p[1],6])}return p}))});
  if(extra.length){const all=[];for(let i=0;i<flat.length;i+=3)all.push([flat[i],flat[i+1],flat[i+2]]);extra.forEach(e=>all.push(e));all.sort((a,b)=>a[2]-b[2]);flat.length=0;all.forEach(t=>flat.push(...t));}
  source+=' ; figures des constellations : Stellarium « modern » (CC BY-SA 4.0)';
}
const data={v:1,source,stars:flat,names:named,cons,lines,dso,mw};
if(figures)data.figures=figures;
const js='// Données du ciel pour la carte du ciel (js/sky-map.js) : générées par outils/sky-data.js, ne pas modifier à la main.\n// Source : '+data.source+'. Licences : vendor/d3-celestial.LICENSE'+(figures?', vendor/stellarium-figures.LICENSE':'')+'\nwindow.SKY_DATA = '+JSON.stringify(data)+';\n';
fs.writeFileSync(OUT,js);console.log('figures',figures?Object.keys(figures).length:0,'stars',flat.length/3,'named',named.length,'cons',cons.length,'dso',dso.length,'ngc',dso.filter(d=>d[6]==='N').length,'named ngc',dso.filter(d=>d[6]==='N'&&d[1]).length,'mw rings',mw.length,mw.map(m=>m.p.length/2).join(','),'bytes',js.length);
