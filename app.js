'use strict';
const $ = id => document.getElementById(id);
const featureLabels = {
  heated_front_seats: 'Heated front seats', heated_rear_seats: 'Heated rear seats',
  ventilated_seats: 'Ventilated seats', heated_steering_wheel: 'Heated steering wheel',
  apple_carplay: 'Apple CarPlay', android_auto: 'Android Auto', remote_start: 'Remote start',
  adaptive_cruise: 'Adaptive cruise control', blind_spot: 'Blind-spot monitoring',
  sunroof: 'Sunroof', awd: 'AWD / 4WD', wireless_charging: 'Wireless charging'
};
let inventory = null;
let canadianEvRatings = [];
const comparison = {a:null, b:null};
let inventoryLoading = true;
const preferenceFieldIds = ['pref-type','pref-condition','pref-seats','pref-colour','pref-price-min','pref-price-max','pref-make','pref-model'];
const preferenceFeatureInputs = {};
const preferencePageSize = 12;
let preferenceMatches = [];
let preferenceVisible = 0;
let preferenceFilters = null;
let preferenceReturnButton = null;
const normalize = value => String(value ?? '').trim().toUpperCase();
const node = (tag, className, text) => {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
};
function date(value) {
  if (!value || Number.isNaN(new Date(value).getTime())) return 'Not yet available';
  return new Intl.DateTimeFormat('en-CA', {timeZone:'America/Toronto', month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(value));
}
function safeSource(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && ['www.myerscadillacgm.ca', 'myerscadillacgm.ca', 'www.myerscadillac.ca', 'myerscadillac.ca'].includes(url.hostname) ? url.href : null; } catch { return null; }
}
function readable(value) {
  if (Array.isArray(value)) return value.map(readable).join(' · ');
  if (value && typeof value === 'object') return Object.entries(value).map(([k,v]) => `${k}: ${readable(v)}`).join(' · ');
  return String(value ?? 'Not confirmed');
}
function appendSourceLinks(parent, sources) {
  for(const source of Array.isArray(sources) ? sources : []) {
    try {
      const url=new URL(source.url);
      if(url.protocol!=='https:') continue;
      const link=node('a','evidence-source',source.title || url.hostname);
      link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';parent.append(link);
    } catch { /* Ignore malformed source URLs. */ }
  }
}
function isBatteryElectric(vehicle) {
  return /^(?:ELECTRIC|BATTERY ELECTRIC|BEV)$/.test(normalize(vehicle.specs?.['Fuel Type'] || vehicle.source_facts?.fuel));
}
function evRating(vehicle) {
  if(vehicle.market !== 'CA' || !isBatteryElectric(vehicle)) return null;
  const specs=vehicle.specs || {};
  const drive={
    'ALL WHEEL DRIVE':'AWD', 'FRONT WHEEL DRIVE':'FWD', 'REAR WHEEL DRIVE':'RWD',
    AWD:'AWD', FWD:'FWD', RWD:'RWD', '4X4':'4WD', '4WD':'4WD', 'FOUR WHEEL DRIVE':'4WD'
  }[normalize(specs['Drive Train']).replaceAll('-',' ')];
  const trim=normalize(vehicle.trim).replace(/^(?:AWD|FWD|RWD|4WD|4X4)\s+/, '')
    .split(/\s+-\s+|\s+\|\s+|\s+W\//)[0].trim();
  const equipment=[...(Array.isArray(specs.Mechanical) ? specs.Mechanical : []),
    ...(Array.isArray(specs.Exterior) ? specs.Exterior : [])];
  const chargerSizes=new Set(equipment.flatMap(line=>{
    const match=/^Charging module,\s*(\d+(?:\.\d+)?) kW\b/i.exec(line);
    return match ? [Number(match[1])] : [];
  }));
  const charger=chargerSizes.size===1 ? [...chargerSizes][0] : null;
  const ratings=canadianEvRatings.filter(r=>{
    if(String(r.year)!==String(vehicle.year) || normalize(r.make)!==normalize(vehicle.make) ||
       normalize(r.model)!==normalize(vehicle.model) || r.drive!==drive) return false;
    if(r.trims && !r.trims.some(name=>trim===normalize(name) ||
      (normalize(name)==='OPTIQ-V' && trim.startsWith('OPTIQ-V ')))) return false;
    if(r.equipment && !r.equipment.every(prefix=>equipment.some(line=>
      normalize(line).split(' (')[0]===normalize(prefix)))) return false;
    return Number.isInteger(r.km) && r.km>0;
  });
  const matches=ratings.filter(r=>r.charger===undefined || r.charger===charger);
  if(matches.length===1) return {rating:matches[0]};
  if(charger===null && ratings.length && ratings.every(r=>r.charger!==undefined)) return {options:ratings};
  return null;
}
function evRangeText(vehicle, result=evRating(vehicle)) {
  if(!isBatteryElectric(vehicle)) return '—';
  const rating=result?.rating;
  if(rating) return `${rating.source==='manufacturer' ? 'Up to ' : ''}${rating.km} km`;
  if(result?.options) return 'Check onboard charger';
  return 'Not confirmed';
}
function rangeFact(vehicle, showSource=false) {
  const result=evRating(vehicle);
  const pair=node('div','ev-range-fact');
  const detail=node('dd','',evRangeText(vehicle,result));
  pair.append(node('dt','','Canadian EV range on a full charge'),detail);
  if(!showSource) return pair;
  const rating=result?.rating;
  if(rating) {
    detail.append(node('span','evidence-provenance',rating.configuration));
    appendSourceLinks(detail,[{url:rating.url,title:rating.source==='nrcan' ? 'Natural Resources Canada rating ↗' : 'Canadian manufacturer estimate ↗'}]);
    if(rating.alternate) appendSourceLinks(detail,[{url:rating.alternate.url,title:rating.alternate.label}]);
    detail.append(node('span','evidence-provenance','Published when new. Actual range varies with weather, driving and battery condition.'));
  } else if(result?.options) {
    for(const option of result.options) {
      detail.append(node('span','evidence-provenance',`${option.km} km · ${option.configuration}`));
    }
    appendSourceLinks(detail,[{url:result.options[0].url,title:'Natural Resources Canada ratings ↗'}]);
  } else {
    detail.append(node('span','evidence-provenance','A matching Canadian rating has not been verified for this configuration.'));
  }
  return pair;
}
function priceText(vehicle) {
  return typeof vehicle.price==='number' ? new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD',maximumFractionDigits:0}).format(vehicle.price) : vehicle.price ? readable(vehicle.price) : 'Not confirmed';
}
function paintText(vehicle) {
  const paint=vehicle.paint || {};
  return paint.status==='listed_name' && paint.name ? readable(paint.name) : paint.status==='conflict' ? 'Needs verification · conflicting paint details' : `Not confirmed${paint.generic_color ? ` · general colour: ${readable(paint.generic_color)}` : ''}`;
}
function engineText(vehicle) {
  const engine=vehicle.engine_details || {};
  return engine.status==='conflict' ? 'Needs verification · conflicting engine details' : engine.status==='listed' && engine.summary ? readable(engine.summary) : 'Not confirmed';
}
function horsepowerText(vehicle) {
  const engine=vehicle.engine_details || {};
  return engine.status==='conflict' ? 'Needs verification' : engine.status==='listed' && engine.horsepower ? readable(engine.horsepower) : 'Not confirmed';
}
function vehicleTitle(vehicle) { return vehicle.title || [vehicle.year,vehicle.make,vehicle.model,vehicle.trim].filter(Boolean).join(' ') || 'Vehicle listing'; }
function conditionText(vehicle) {
  const value = normalize(vehicle.sale_class ?? vehicle.specs?.['Sale Class']);
  return value === 'NEW' ? 'New' : value === 'USED' ? 'Used' : 'Not provided';
}
function isDemo(vehicle) { return vehicle.demo_status === 'listed_demo'; }
function odometerText(vehicle) {
  const mileage = vehicle.mileage;
  if(mileage) {
    if(typeof mileage.value !== 'number' || !Number.isFinite(mileage.value) || mileage.value < 0 || mileage.status === 'not_confirmed') return 'Not provided';
    const value = new Intl.NumberFormat('en-CA').format(mileage.value);
    return mileage.status === 'listed' && ['km','mi'].includes(mileage.unit) ? `${value} ${mileage.unit}` : `${value} · unit not confirmed`;
  }
  const text = String(vehicle.specs?.Odometer ?? '').trim();
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:\s*km)?$/i.test(text)) return 'Not provided';
  const value = Number(text.replace(/,/g,'').replace(/\s*km$/i,''));
  return Number.isFinite(value) ? `${new Intl.NumberFormat('en-CA').format(value)}${/km$/i.test(text) ? ' km' : ' · unit not confirmed'}` : 'Not provided';
}
function seatingText(vehicle, field) {
  const seating = vehicle.seating;
  if(seating?.status === 'conflict') return 'Needs verification · conflicting seating details';
  if(seating?.status !== 'listed') return 'Not confirmed';
  if(field === 'capacity') return Number.isInteger(seating.capacity) && seating.capacity > 0 ? `${seating.capacity} seats` : 'Not confirmed';
  return seating[field] || 'Not confirmed';
}
function featureText(vehicle,key) {
  const feature=vehicle.features?.[key];
  if(feature?.status==='absent') return 'Explicitly absent';
  if(feature?.status!=='present') return 'Not confirmed';
  return ['manufacturer_package','dealer_package'].includes(feature.evidence_type) ? 'Package verified' : 'Listed';
}
function sameVehicle(a,b) {
  return a===b || Boolean(a && b && ((a.vin && normalize(a.vin)===normalize(b.vin)) || (a.stock && normalize(a.stock)===normalize(b.stock))));
}
function selectComparison(slot,vehicle) {
  const other=slot==='a' ? 'b' : 'a';
  if(sameVehicle(vehicle,comparison[other])) {
    $('compare-status').textContent=`That vehicle is already selected as ${other.toUpperCase()}. Choose a different vehicle for ${slot.toUpperCase()}.`;
    return;
  }
  comparison[slot]=vehicle;
  $(`compare-${slot}`).value=vehicle.stock || vehicle.vin || '';
  renderComparison();
}
function renderComparison() {
  for(const slot of ['a','b']) {
    const vehicle=comparison[slot];
    $(`selected-${slot}`).textContent=vehicle ? `${vehicleTitle(vehicle)} · Stock ${vehicle.stock || 'not confirmed'}` : 'No vehicle selected';
    $(`remove-${slot}`).hidden=!vehicle;
  }
  const ready=Boolean(comparison.a && comparison.b);
  $('compare-output').hidden=!ready;
  $('comparison-table').replaceChildren();
  $('clear-comparison').disabled=!comparison.a && !comparison.b;
  $('compare-status').textContent=ready ? 'Two vehicles selected. Review their details side by side below.' : comparison.a || comparison.b ? `Choose vehicle ${comparison.a ? 'B' : 'A'} to complete your comparison.` : 'Choose two different vehicles to begin. Exact VIN and stock matches only.';
  if(!ready) return;
  const a=comparison.a,b=comparison.b;
  const table=node('table','comparison-table');
  const caption=node('caption','sr-only','Exact listing comparison: vehicle A and vehicle B');table.append(caption);
  const head=node('thead');const headRow=node('tr');headRow.append(node('th','','Vehicle'));
  for(const [slot,vehicle] of [['A',a],['B',b]]) { const cell=node('th');cell.scope='col';cell.append(node('span','comparison-letter',slot),node('strong','',vehicleTitle(vehicle)),node('small','',`Stock ${vehicle.stock || 'Not confirmed'}`),node('small','',`VIN ${vehicle.vin || 'Not confirmed'}`));headRow.append(cell); }
  head.append(headRow);table.append(head);
  const body=node('tbody');let shown=0;
  const labels={...featureLabels};
  for(const v of [a,b]) for(const [key,f] of Object.entries(v.features || {})) labels[key]=f.label || labels[key] || key.replaceAll('_',' ');
  const rows=[['New / Used',conditionText(a),conditionText(b)],['Demo designation',isDemo(a) ? 'Demo' : 'Not confirmed',isDemo(b) ? 'Demo' : 'Not confirmed'],['Odometer',odometerText(a),odometerText(b)],['Seating capacity',seatingText(a,'capacity'),seatingText(b,'capacity')],['Seating layout',seatingText(a,'layout'),seatingText(b,'layout')],['Second-row seats',seatingText(a,'second_row'),seatingText(b,'second_row')],['Advertised price (CAD)',priceText(a),priceText(b)],['Listed trim',a.trim || 'Not confirmed',b.trim || 'Not confirmed'],['Official exterior paint',paintText(a),paintText(b)],['Exact engine',engineText(a),engineText(b)],['Horsepower',horsepowerText(a),horsepowerText(b)]];
  if(isBatteryElectric(a) || isBatteryElectric(b)) {
    rows.push(['Canadian EV range',evRangeText(a),evRangeText(b)]);
  }
  rows.push(...Object.entries(labels).map(([key,label])=>[label,featureText(a,key),featureText(b,key)]));
  for(const [label,av,bv] of rows) {
    // Provenance differences alone are not equipment differences.
    const equal=av===bv || (['Listed','Package verified'].includes(av) && ['Listed','Package verified'].includes(bv));
    if($('differences-only').checked && equal) continue;
    const row=node('tr',!equal ? 'different' : '');const heading=node('th','',label);heading.scope='row';row.append(heading);
    for(const value of [av,bv]) row.append(node('td',/Not confirmed|Needs verification/.test(value) ? 'unknown' : '',value));
    body.append(row);shown++;
  }
  if(!shown) { const row=node('tr');const cell=node('td','comparison-empty','No differences in the recorded comparison fields. Unconfirmed equipment still needs verification.');cell.colSpan=3;row.append(cell);body.append(row); }
  const freshness=node('tr');const heading=node('th','','Listing last observed');heading.scope='row';freshness.append(heading,node('td','',date(a.observed_at)),node('td','',date(b.observed_at)));body.append(freshness);
  table.append(body);$('comparison-table').append(table);
}
function initializeComparison() {
  $('query').disabled=false;
  $('search-form').querySelector('button[type="submit"]').disabled=false;
  const options=[];
  for(const vehicle of inventory.vehicles) for(const value of [vehicle.stock,vehicle.vin].filter(Boolean)) {
    const option=node('option');option.value=value;option.label=vehicleTitle(vehicle);options.push(option);
  }
  $('vehicle-options').replaceChildren(...options);
  for(const slot of ['a','b']) {
    $(`compare-${slot}`).disabled=false;
    $(`compare-form-${slot}`).querySelector('button[type="submit"]').disabled=false;
  }
  renderComparison();
}
for(const slot of ['a','b']) {
  $(`compare-form-${slot}`).addEventListener('submit',event=>{
    event.preventDefault();
    if(!inventory) return;
    const query=normalize($(`compare-${slot}`).value);
    if(!query) { $('compare-status').textContent=`Enter a VIN or stock number for vehicle ${slot.toUpperCase()}.`;return; }
    const matches=inventory.vehicles.filter(v=>normalize(v.stock)===query || normalize(v.vin)===query);
    if(matches.length!==1) { $('compare-status').textContent=matches.length ? 'More than one saved record has that identity. Verify the VIN before comparing.' : 'No exact match. Check the full VIN or stock number; your existing selection has not changed.';return; }
    selectComparison(slot,matches[0]);
  });
  $(`remove-${slot}`).addEventListener('click',()=>{comparison[slot]=null;$(`compare-${slot}`).value='';renderComparison();$(`compare-${slot}`).focus();});
}
$('differences-only').addEventListener('change',renderComparison);
$('clear-comparison').addEventListener('click',()=>{comparison.a=null;comparison.b=null;for(const slot of ['a','b']) $(`compare-${slot}`).value='';$('differences-only').checked=false;renderComparison();$('compare-a').focus();});

function vehicleCard(vehicle) {
  const card = node('article','vehicle');
  const header = node('div','vehicle-header');
  const identity = node('div');
  identity.append(node('p','eyebrow','EXACT MYERS LISTING'));
  const fallback = [vehicle.year,vehicle.make,vehicle.model].filter(Boolean).join(' ');
  identity.append(node('h3','',vehicle.title || fallback || 'Vehicle listing'));
  const badges = node('div','vehicle-designations');
  badges.append(node('span','badge condition',conditionText(vehicle) === 'Not provided' ? 'New / Used: Not provided' : conditionText(vehicle)));
  if(isDemo(vehicle)) badges.append(node('span','badge demo','Demo'));
  identity.append(badges);
  const ids = node('div','identifiers');
  for (const [label,value] of [['Stock',vehicle.stock],['VIN',vehicle.vin],['Listed trim',vehicle.trim]]) {
    const item = node('span','',`${label} `); item.append(node('b','',value || 'Not confirmed')); ids.append(item);
  }
  identity.append(ids);
  const paint=vehicle.paint || {};
  const engine=vehicle.engine_details || {};
  const facts=node('dl','quick-facts');
  for(const [label,value] of [['Advertised price',priceText(vehicle)],['Official exterior paint',paintText(vehicle)],['Exact engine',engineText(vehicle)],['Horsepower',horsepowerText(vehicle)]]) {
    const pair=node('div');pair.append(node('dt','',label),node('dd','',value));facts.append(pair);
  }
  if(isBatteryElectric(vehicle)) facts.append(rangeFact(vehicle,true));
  if(conditionText(vehicle) === 'Used' || isDemo(vehicle)) {
    const mileage = node('div','odometer-fact');
    mileage.append(node('dt','','Odometer'),node('dd','',odometerText(vehicle)));facts.append(mileage);
  }
  identity.append(facts);
  header.append(identity);
  const source = safeSource(vehicle.source_url);
  if (source) { const link = node('a','source-link','View Myers listing ↗'); link.href=source;link.target='_blank';link.rel='noopener noreferrer';header.append(link); }
  card.append(header);
  const compareActions=node('div','card-actions');
  for(const slot of ['a','b']) {
    const button=node('button','secondary-button',`Compare as ${slot.toUpperCase()}`);button.type='button';
    button.addEventListener('click',()=>{selectComparison(slot,vehicle);$('compare-heading').setAttribute('tabindex','-1');$('compare-heading').focus();$('compare-heading').scrollIntoView({block:'start'});});compareActions.append(button);
  }
  card.append(compareActions);
  const section = node('section','feature-section');
  section.append(node('h4','section-label','Feature checklist'));
  const grid = node('div','feature-grid');
  const labels = {...featureLabels};
  for (const [key,value] of Object.entries(vehicle.features || {})) labels[key]=value.label || labels[key] || key.replaceAll('_',' ');
  for (const [key,label] of Object.entries(labels)) {
    const feature = vehicle.features?.[key] || {};
    const status = ['present','absent'].includes(feature.status) ? feature.status : 'not_confirmed';
    const row = node('div','feature');
    const packageVerified = status === 'present' && ['manufacturer_package','dealer_package'].includes(feature.evidence_type);
    row.append(node('span','',label),node('span',`badge ${packageVerified ? 'package_verified' : status}`,packageVerified ? 'Package verified' : {present:'Listed',absent:'Explicitly absent',not_confirmed:'Not confirmed'}[status]));
    const evidence = Array.isArray(feature.evidence) ? feature.evidence.map(readable).join(' | ') : readable(feature.evidence || '');
    if(evidence) row.title=evidence;
    grid.append(row);
  }
  section.append(grid); card.append(section);
  const details = node('details','details');
  details.append(node('summary','','More details · specifications & source evidence'));
  const seatingPanel = node('section','seating-details');
  seatingPanel.append(node('h4','section-label','Seating'));
  const seatingFacts = node('dl','quick-facts');
  for(const [label,field] of [['Seating capacity','capacity'],['Seating layout','layout'],['Second-row seats','second_row']]) {
    const pair=node('div');pair.append(node('dt','',label),node('dd','',seatingText(vehicle,field)));seatingFacts.append(pair);
  }
  seatingPanel.append(seatingFacts);
  if(vehicle.seating?.note) seatingPanel.append(node('p','hint',vehicle.seating.note));
  if(vehicle.seating?.evidence?.length) seatingPanel.append(node('p','hint',readable(vehicle.seating.evidence)));
  appendSourceLinks(seatingPanel,vehicle.seating?.sources);
  details.append(seatingPanel);
  const secondary=node('dl','specs');
  for(const [key,label] of [['displacement','Displacement'],['cylinders','Cylinders'],['configuration','Engine configuration'],['turbo','Turbo'],['fuel','Engine fuel'],['hp_rpm','Horsepower RPM']]) {
    const pair=node('div','spec');pair.append(node('dt','',label),node('dd','',engine.status==='conflict' ? 'Needs verification' : engine[key]===true ? 'Listed' : engine[key]===false ? 'Explicitly not equipped' : readable(engine[key])));secondary.append(pair);
  }
  details.append(secondary,node('h4','section-label','Engine evidence'));
  if(Array.isArray(engine.evidence) && engine.evidence.length) {
    const engineEvidence=node('ul','packages');engine.evidence.forEach(value=>engineEvidence.append(node('li','',readable(value))));details.append(engineEvidence);
  } else details.append(node('p','paint-evidence','No explicit engine evidence recorded. Displacement, cylinder count, configuration, turbo, fuel and horsepower are not inferred from model or trim.'));
  details.append(node('h4','section-label','Paint evidence'));
  if(paint.evidence && (!Array.isArray(paint.evidence) || paint.evidence.length)) details.append(node('p','paint-evidence',readable(paint.evidence)));
  else details.append(node('p','paint-evidence','No explicit paint-name evidence recorded. A general colour is not a verified official paint name.'));
  if(paint.status==='conflict') details.append(node('p','package-reason','Paint sources conflict. Confirm the exact paint name against this VIN before relying on it.'));
  const paintSource=safeSource(paint.source_url);
  if(paintSource) appendSourceLinks(details,[{title:'Paint listing source ↗',url:paintSource}]);

  const specs = Object.entries(vehicle.specs || {});
  if(specs.length) { const dl=node('dl','specs'); for(const [key,value] of specs){const pair=node('div','spec');pair.append(node('dt','',key.replaceAll('_',' ')),node('dd','',readable(value)));dl.append(pair);} details.append(dl); }
  else details.append(node('p','hint','No structured specifications have been confirmed from this listing.'));
  const packagePanel=node('section','package-panel');
  packagePanel.append(node('h4','section-label','Packages & their contents'));
  const audit=vehicle.package_audit;
  if(audit) {
    const review=audit.status!=='complete' || Number(audit.unresolved)>0 || Number(audit.partial)>0;
    packagePanel.append(node('p',`package-audit ${review ? 'needs-review' : ''}`,`${audit.total ?? 0} packages recorded · ${audit.expanded ?? 0} expanded · ${audit.partial ?? 0} partial · ${audit.unresolved ?? 0} unresolved. ${review ? 'Package contents need review.' : 'Recorded package-content audit complete.'}`));
  }
  const packageContents=Array.isArray(vehicle.package_contents) ? vehicle.package_contents : [];
  if(packageContents.length) {
    const statusLabels={verified_listing:'Contents verified on listing',verified_manufacturer:'Contents verified · manufacturer',verified_dealer:'Contents verified · dealer factory options',partial:'Some contents verified',unresolved:'Contents not yet verified'};
    for(const pkg of packageContents) {
      const box=node('details','package-content');
      const summary=node('summary');summary.append(node('span','package-name',pkg.name || 'Unnamed package'));
      const confirmed=['verified_listing','verified_manufacturer','verified_dealer'].includes(pkg.status);
      summary.append(node('span',`badge ${confirmed ? 'package_verified' : 'not_confirmed'}`,statusLabels[pkg.status] || statusLabels.unresolved));box.append(summary);
      if(Array.isArray(pkg.items) && pkg.items.length) {
        const items=node('ul','packages package-items');
        pkg.items.forEach(item=>{
          const row=node('li');
          if(typeof item==='string') row.append(node('span','',item));
          else {
            row.append(node('span','package-item-name',item.name || item.label || item.text || 'Package item'));
            const verified=['present','listed','verified','verified_listing','verified_manufacturer','verified_dealer'].includes(item.status);
            row.append(node('span',`badge ${verified ? 'package_verified':'not_confirmed'}`,verified ? 'Verified' : item.status==='absent' ? 'Explicitly absent' : 'Not confirmed'));
            if(item.evidence?.length || item.sources?.length) {
              const proof=node('details','item-evidence');proof.append(node('summary','','Item evidence'));
              if(item.evidence?.length) proof.append(node('p','',readable(item.evidence)));
              appendSourceLinks(proof,item.sources);row.append(proof);
            }
          }
          items.append(row);
        });box.append(items);
      } else box.append(node('p','hint','Actual package contents have not yet been verified. No equipment is assumed from the package name.'));
      if(pkg.reason) box.append(node('p','package-reason',readable(pkg.reason)));
      if(pkg.source_type) box.append(node('p','evidence-provenance',`Evidence type: ${String(pkg.source_type).replaceAll('_',' ')}`));
      appendSourceLinks(box,pkg.sources);
      packagePanel.append(box);
    }
  } else if(Array.isArray(vehicle.packages) && vehicle.packages.length) {
    packagePanel.append(node('p','hint','Package names/text recorded; individual contents are not yet expanded or verified.'));
    const list=node('ul','packages');vehicle.packages.forEach(value=>list.append(node('li','',readable(value))));packagePanel.append(list);
  } else packagePanel.append(node('p','hint','No package information confirmed. This does not mean no packages are equipped.'));
  card.append(packagePanel);
  const evidenceItems = Object.entries(vehicle.features || {}).filter(([,f]) => (Array.isArray(f.evidence) && f.evidence.length) || (Array.isArray(f.sources) && f.sources.length));
  if(evidenceItems.length){
    details.append(node('h4','section-label','Feature evidence & sources'));
    const list=node('ul','packages');
    for(const [key,f] of evidenceItems){
      const evidence=Array.isArray(f.evidence) ? f.evidence.map(readable).join(' · ') : '';
      const item=node('li','',`${labels[key] || key}: ${evidence}`);
      if(f.evidence_type==='manufacturer_package') item.append(node('span','evidence-provenance',' Verified from the listed package and official manufacturer package information.'));
      if(f.evidence_type==='dealer_package') item.append(node('span','evidence-provenance',' Verified from the listed package and dealer factory-options information, not manufacturer documentation.'));
      appendSourceLinks(item,f.sources);
      list.append(item);
    }
    details.append(list);
  }
  card.append(details,node('p','observed',`Listing last observed: ${date(vehicle.observed_at)}. Equipment is never inferred from the trim name.`));
  return card;
}
function searchStatus(message, state = 'ready') {
  $('result-status').textContent = message;
  $('search-feedback').className = `search-feedback ${state}`;
  $('view-result').hidden = state !== 'success';
}
function render(query = '') {
  const normalized = normalize(query);
  $('results').replaceChildren();
  $('result-panel').hidden = true;
  $('reset').hidden = !normalized;
  if(inventoryLoading) { searchStatus('Loading saved inventory. Search will be available shortly.', 'loading');return; }
  if(!inventory){searchStatus('Inventory unavailable. The saved inventory could not be loaded. Reload this page or use the official Myers inventory link below.', 'error');return;}
  if(!inventory.vehicles.length){searchStatus('No verified vehicles saved yet. The first successful refresh will populate this database.', 'notice');return;}
  if(!normalized) { searchStatus('Enter a full VIN or stock number to find a vehicle.');return; }
  const matches = inventory.vehicles.filter(v => normalize(v.vin) === normalized || normalize(v.stock) === normalized);
  if(!matches.length){searchStatus('No exact match in saved inventory. Check the full VIN or stock number. A missing match does not establish that a vehicle is sold or unavailable.', 'notice');return;}
  if(matches.length !== 1){searchStatus('More than one saved record has that identity. Check the full VIN to identify the correct vehicle; no vehicle has been selected.', 'notice');return;}
  const vehicle = matches[0];
  $('results').replaceChildren(vehicleCard(vehicle));
  $('result-panel').hidden = false;
  searchStatus(`Vehicle found: ${vehicleTitle(vehicle)} · Stock ${vehicle.stock || 'not confirmed'}.`, 'success');
}
// Preference matching uses explicit saved facts only, never a model/trim or title guess.
function listedText(value) {
  return typeof value === 'string' && !/^(?:unknown|not (?:confirmed|provided)|n\/?a|none|null)$/i.test(value.trim()) ? value.trim() : '';
}
function bodyCategory(vehicle) {
  const body = normalize(vehicle.specs?.['Body Style']);
  const groups = {
    truck:['TRUCK','PICKUP','PICKUP TRUCK'],
    car:['CAR','SEDAN','COUPE','CONVERTIBLE','HATCHBACK','WAGON'],
    suv:['SUV','SPORT UTILITY','SPORT UTILITY VEHICLE','CROSSOVER'],
    van:['VAN','MINIVAN','CARGO VAN','PASSENGER VAN'],
    other:['OTHER']
  };
  return Object.keys(groups).find(key=>groups[key].includes(body)) || '';
}
function exteriorColour(vehicle) {
  if(vehicle.paint?.status === 'conflict') return '';
  const source = normalize(vehicle.paint?.generic_color || vehicle.specs?.['Exterior Color']);
  const colours = ['Black','White','Grey','Silver','Red','Blue','Green','Brown','Beige','Gold','Yellow','Orange','Purple','Pink'];
  return colours.find(colour=>normalize(colour) === (source === 'GRAY' ? 'GREY' : source)) || '';
}
function confirmedSeats(vehicle) {
  const seating = vehicle.seating;
  return seating?.status === 'listed' && Number.isInteger(seating.capacity) && seating.capacity > 0 ? seating.capacity : null;
}
function confirmedPrice(vehicle) {
  return typeof vehicle.price === 'number' && Number.isFinite(vehicle.price) && vehicle.price > 0 ? vehicle.price : null;
}
function matchesPreferences(vehicle, filters) {
  const price = confirmedPrice(vehicle);
  if(filters.minPrice !== null && (price === null || price < filters.minPrice)) return false;
  if(filters.maxPrice !== null && (price === null || price > filters.maxPrice)) return false;
  if(filters.type && bodyCategory(vehicle) !== filters.type) return false;
  if(filters.condition && (filters.condition === 'demo' ? !isDemo(vehicle) : normalize(conditionText(vehicle)) !== normalize(filters.condition))) return false;
  if(filters.seats !== null && confirmedSeats(vehicle) !== filters.seats) return false;
  if(filters.colour && exteriorColour(vehicle) !== filters.colour) return false;
  if(filters.make && normalize(listedText(vehicle.make)) !== normalize(filters.make)) return false;
  if(filters.model && normalize(listedText(vehicle.model)) !== normalize(filters.model)) return false;
  return filters.features.every(key=>vehicle.features?.[key]?.status === 'present');
}
function preferenceStatus(message, state = 'ready') {
  $('preference-status').textContent = message;
  $('preference-feedback').className = `search-feedback ${state}`;
}
function preferenceReadyStatus() {
  if(inventoryLoading) preferenceStatus('Loading saved inventory. Preference search will be available shortly.', 'loading');
  else if(!inventory) preferenceStatus('Inventory unavailable. Reload this page or open the official Myers inventory below.', 'error');
  else if(!inventory.vehicles.length) preferenceStatus('No verified vehicles saved yet. The first successful refresh will populate this database.', 'notice');
  else preferenceStatus('Choose at least one preference, then find matching vehicles.');
}
function selectOptions(id, values, placeholder) {
  const first = node('option','',placeholder);first.value='';
  const options = values.map(value=>{const option=node('option','',String(value));option.value=String(value);return option;});
  $(id).replaceChildren(first,...options);$(id).value='';
}
function uniqueListedValues(vehicles, key) {
  const values = new Map();
  for(const vehicle of vehicles) {
    const value = listedText(vehicle[key]);
    if(value && !values.has(normalize(value))) values.set(normalize(value),value);
  }
  return [...values.values()].sort((a,b)=>a.localeCompare(b));
}
function updatePreferenceModels() {
  const make = $('pref-make').value;
  selectOptions('pref-model',uniqueListedValues(inventory?.vehicles.filter(v=>!make || normalize(v.make)===normalize(make)) || [],'model'),'Any model');
}
function clearPreferenceResults() {
  preferenceMatches=[];preferenceVisible=0;preferenceFilters=null;preferenceReturnButton=null;
  $('preference-results').replaceChildren();$('applied-preferences').replaceChildren();
  $('preference-matches').hidden=true;$('more-preferences').hidden=true;$('preference-shown').textContent='';
  $('preference-detail').replaceChildren();$('preference-detail-panel').hidden=true;$('preferences-discovery').hidden=false;
}
function preferencesChanged() {
  clearPreferenceResults();
  if(inventory) preferenceStatus('Preferences changed. Select “Find matching vehicles” to see updated matches.');
  else preferenceReadyStatus();
}
function initializePreferences() {
  selectOptions('pref-make',uniqueListedValues(inventory.vehicles,'make'),'Any make');
  updatePreferenceModels();
  selectOptions('pref-colour',[...new Set(inventory.vehicles.map(exteriorColour).filter(Boolean))].sort(),'Any colour');
  const capacities=[...new Set(inventory.vehicles.map(confirmedSeats).filter(value=>value!==null))].sort((a,b)=>a-b);
  selectOptions('pref-seats',capacities,'Any seat count');
  for(const option of $('pref-seats').children) if(option.value) option.textContent=`${option.value} seats`;
  $('preference-controls').disabled=false;
  preferenceReadyStatus();
}
function readPreferences() {
  const prices = {};
  for(const [field,key] of [['pref-price-min','minPrice'],['pref-price-max','maxPrice']]) {
    const raw = $(field).value.trim();
    const value = raw === '' ? null : Number(raw);
    if(value !== null && (!Number.isFinite(value) || value < 0 || !Number.isInteger(value))) return {error:'Enter a valid whole-dollar price of zero or more.',field};
    prices[key]=value;
  }
  if(prices.minPrice !== null && prices.maxPrice !== null && prices.minPrice > prices.maxPrice) return {error:'Minimum price must be less than or equal to maximum price.',field:'pref-price-max'};
  return {...prices,type:$('pref-type').value,condition:$('pref-condition').value,seats:$('pref-seats').value ? Number($('pref-seats').value) : null,colour:$('pref-colour').value,make:$('pref-make').value,model:$('pref-model').value,features:Object.keys(preferenceFeatureInputs).filter(key=>preferenceFeatureInputs[key].checked)};
}
function preferenceDescriptions(filters) {
  const descriptions=[];
  const types={truck:'Truck',car:'Car',suv:'SUV',van:'Van / minivan',other:'Other listed type'};
  if(filters.type) descriptions.push(types[filters.type]);
  if(filters.condition) descriptions.push({new:'New',used:'Used',demo:'Demo'}[filters.condition]);
  if(filters.minPrice !== null) descriptions.push(`From ${priceText({price:filters.minPrice})} CAD`);
  if(filters.maxPrice !== null) descriptions.push(`Up to ${priceText({price:filters.maxPrice})} CAD`);
  if(filters.seats !== null) descriptions.push(`${filters.seats} seats`);
  if(filters.colour) descriptions.push(`${filters.colour} exterior`);
  if(filters.make) descriptions.push(filters.make);
  if(filters.model) descriptions.push(filters.model);
  for(const key of filters.features) descriptions.push(featureLabels[key]);
  return descriptions;
}
function focusComparison() {
  $('compare-heading').setAttribute('tabindex','-1');$('compare-heading').focus();$('compare-heading').scrollIntoView({block:'start'});
}
function compactVehicleCard(vehicle) {
  const card = node('article','match-card');
  const labels = node('div','match-designations');
  const condition=conditionText(vehicle);
  labels.append(node('span','badge condition',condition === 'Not provided' ? 'Condition not confirmed' : condition));
  if(isDemo(vehicle)) labels.append(node('span','badge demo','Demo'));
  const body=listedText(vehicle.specs?.['Body Style']);
  if(body) labels.append(node('span','match-body',body));
  card.append(labels,node('h3','',vehicleTitle(vehicle)),node('p','match-stock',`Stock ${vehicle.stock || 'not confirmed'} · VIN ${vehicle.vin || 'not confirmed'}`));
  const price=confirmedPrice(vehicle);
  card.append(node('p','match-price',price === null ? 'Price not confirmed' : `${priceText(vehicle)} CAD`));
  const facts=node('dl','match-facts');
  for(const [label,value] of [['Seating',seatingText(vehicle,'capacity')],['Exterior paint',paintText(vehicle)]]) {
    const pair=node('div');pair.append(node('dt','',label),node('dd','',value));facts.append(pair);
  }
  if(isBatteryElectric(vehicle)) facts.append(rangeFact(vehicle));
  card.append(facts);
  if(preferenceFilters.features.length) card.append(node('p','match-proof',`✓ All ${preferenceFilters.features.length} required ${preferenceFilters.features.length===1?'feature':'features'} confirmed · see details for evidence`));
  card.append(node('p','match-observed',`Listing observed ${date(vehicle.observed_at)}`));
  const actions=node('div','match-actions');
  const details=node('button','match-detail-button','View details');details.type='button';details.setAttribute('aria-label',`View details for ${vehicleTitle(vehicle)}, stock ${vehicle.stock || 'not confirmed'}`);
  details.addEventListener('click',()=>{
    preferenceReturnButton=details;$('preference-detail').replaceChildren(vehicleCard(vehicle));
    $('preferences-discovery').hidden=true;$('preference-detail-panel').hidden=false;
    $('preference-detail-title').focus({preventScroll:true});$('preference-detail-title').scrollIntoView({block:'start'});
  });
  actions.append(details);
  for(const slot of ['a','b']) {
    const button=node('button','secondary-button',`Compare ${slot.toUpperCase()}`);button.type='button';button.setAttribute('aria-label',`Compare ${vehicleTitle(vehicle)}, stock ${vehicle.stock || 'not confirmed'}, as ${slot.toUpperCase()}`);
    button.addEventListener('click',()=>{selectComparison(slot,vehicle);focusComparison();});actions.append(button);
  }
  card.append(actions);return card;
}
function showMorePreferenceMatches() {
  const previous=preferenceVisible;
  preferenceVisible=Math.min(preferenceVisible+preferencePageSize,preferenceMatches.length);
  const newCards=preferenceMatches.slice(previous,preferenceVisible).map(compactVehicleCard);
  $('preference-results').append(...newCards);
  $('preference-shown').textContent=`Showing ${preferenceVisible} of ${preferenceMatches.length} matching vehicles.`;
  $('more-preferences').hidden=preferenceVisible>=preferenceMatches.length;
  $('more-preferences').textContent=`Show ${Math.min(preferencePageSize,preferenceMatches.length-preferenceVisible)} more matches`;
  // Keep keyboard users at the start of newly revealed results, not beyond them.
  if(previous && newCards.length) {newCards[0].setAttribute('tabindex','-1');newCards[0].focus();}
}
function findPreferenceMatches() {
  clearPreferenceResults();
  if(!inventory || inventoryLoading) {preferenceReadyStatus();return;}
  if(!inventory.vehicles.length) {preferenceReadyStatus();return;}
  const filters=readPreferences();
  if(filters.error) {preferenceStatus(filters.error,'notice');$(filters.field).focus();return;}
  const descriptions=preferenceDescriptions(filters);
  if(!descriptions.length) {preferenceReadyStatus();return;}
  preferenceFilters=filters;
  preferenceMatches=inventory.vehicles.filter(vehicle=>matchesPreferences(vehicle,filters)).sort((a,b)=>(confirmedPrice(a) ?? Infinity)-(confirmedPrice(b) ?? Infinity) || vehicleTitle(a).localeCompare(vehicleTitle(b)) || String(a.stock || '').localeCompare(String(b.stock || '')));
  if(!preferenceMatches.length) {preferenceStatus('No confirmed matches in the saved inventory. Try widening the price range or removing a requirement. Unconfirmed details are excluded, so this does not establish that Myers has no suitable vehicle.','notice');return;}
  $('applied-preferences').replaceChildren(...descriptions.map(text=>node('span','preference-chip',text)));
  $('preference-matches').hidden=false;
  $('preference-results-title').textContent=`${preferenceMatches.length} matching ${preferenceMatches.length===1?'vehicle':'vehicles'}`;
  preferenceStatus(`${preferenceMatches.length} ${preferenceMatches.length===1?'vehicle matches':'vehicles match'} every selected preference in the saved inventory. Review the shortlist below; availability must be confirmed with Myers.`,'success');
  showMorePreferenceMatches();
  $('preference-results-title').focus({preventScroll:true});$('preference-results-title').scrollIntoView({block:'start'});
}
function setActiveView(focus = false) {
  const preferences=window.location.hash==='#preferences';
  const marketplace=window.location.hash==='#marketplace';
  const leads=window.location.hash==='#leads';
  $('leads-view').hidden=!leads;
  $('marketplace-view').hidden=!marketplace;
  $('lookup-view').hidden=preferences||marketplace||leads;$('preferences-view').hidden=!preferences;
  for(const [id,active] of [['nav-lookup',!preferences&&!marketplace&&!leads],['nav-preferences',preferences],['nav-marketplace',marketplace],['nav-leads',leads]]) $(id).setAttribute('aria-current',active ? 'page' : 'false');
  if(focus) {
    const heading=leads ? $('leads-heading') : marketplace ? $('marketplace-heading') : preferences ? ($('preference-detail-panel').hidden ? $('preferences-heading') : $('preference-detail-title')) : $('search-heading');
    heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true});heading.scrollIntoView({block:'start'});
  }
}
for(const view of ['lookup','preferences','marketplace','leads']) $('nav-'+view).addEventListener('click',event=>{
  if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button>0) return;
  event.preventDefault();window.location.hash=view;setActiveView(true);
});
window.addEventListener('hashchange',()=>setActiveView(true));
setActiveView();
for(const [key,label] of Object.entries(featureLabels)) {
  const wrapper=node('label','preference-feature');
  const input=node('input');input.type='checkbox';input.value=key;input.name='required-feature';input.addEventListener('change',preferencesChanged);
  preferenceFeatureInputs[key]=input;wrapper.append(input,node('span','',label));$('preference-features').append(wrapper);
}
for(const id of preferenceFieldIds) $(id).addEventListener(id.includes('price') ? 'input' : 'change',()=>{if(id==='pref-make') updatePreferenceModels();preferencesChanged();});
$('preferences-form').addEventListener('submit',event=>{event.preventDefault();findPreferenceMatches();});
$('reset-preferences').addEventListener('click',()=>{
  for(const id of preferenceFieldIds) $(id).value='';
  for(const input of Object.values(preferenceFeatureInputs)) input.checked=false;
  updatePreferenceModels();clearPreferenceResults();preferenceReadyStatus();$('pref-type').focus();
});
$('more-preferences').addEventListener('click',showMorePreferenceMatches);
$('back-to-preferences').addEventListener('click',()=>{
  $('preference-detail').replaceChildren();$('preference-detail-panel').hidden=true;$('preferences-discovery').hidden=false;
  if(preferenceReturnButton) {preferenceReturnButton.focus({preventScroll:true});preferenceReturnButton.scrollIntoView({block:'nearest'});}
});
preferenceReadyStatus();

function updateHealth(data) {
  const successTime = new Date(data.last_success || '').getTime();
  const nextRefresh = new Date(data.next_refresh || '').getTime();
  const missedRefresh = Number.isFinite(nextRefresh) && Date.now()>nextRefresh+60*60*1000;
  const old = !Number.isFinite(successTime) || missedRefresh || Date.now()-successTime>27*60*60*1000;
  const partial = Boolean(data.last_partial_success && (!data.last_success || new Date(data.last_partial_success)>new Date(data.last_success)));
  const stale = Boolean(data.stale || data.error || old || partial);
  $('health-dot').className = `dot${stale?' stale':''}`;
  $('health-title').textContent = !data.last_success ? (data.last_partial_success ? 'Partial inventory · verification incomplete' : 'Awaiting first successful refresh') : partial ? 'Partial refresh · some listings need verification' : stale ? 'Saved inventory may be out of date' : 'Latest refresh successful';
  $('health-detail').textContent = data.last_success ? `Last success: ${date(data.last_success)}` : (data.last_partial_success ? 'No complete inventory refresh has succeeded yet.' : 'No live inventory has been verified yet.');
  if(data.error){
    $('refresh-warning').hidden=false;
    $('refresh-warning').textContent=data.last_success ? 'The latest refresh is incomplete. Previously verified information is still available.' : 'Inventory coverage is incomplete. Confirm availability and unverified details with Myers.';
    $('refresh-diagnostic').hidden=false;$('refresh-diagnostic').textContent=readable(data.error);
  }
  if(data.coverage || data.refresh_stats || data.last_partial_success || data.error || data.failures?.length) {
    $('coverage').hidden=false;
    const stats=data.refresh_stats;
    const counts=stats ? `${stats.discovered ?? '—'} listings discovered · ${stats.verified ?? 0} verified this run · ${stats.failed ?? 0} could not be verified · ${stats.retained ?? 0} retained from earlier` : '';
    $('coverage-summary').textContent=[data.coverage,counts].filter(Boolean).join(' ');
    $('partial-time').textContent=data.last_partial_success ? `Last partial refresh: ${date(data.last_partial_success)}. Check each vehicle’s observation time; this is not a guarantee of full lot coverage.` : '';
  }
  if(Array.isArray(data.failures) && data.failures.length) {
    $('failures').hidden=false;
    for(const failure of data.failures) {
      const item=node('li','',`${failure.reason || 'Listing not verified'} `);const url=safeSource(failure.source_url);
      if(url){const link=node('a','','Open source ↗');link.href=url;link.target='_blank';link.rel='noopener noreferrer';item.append(link);}
      $('failure-list').append(item);
    }
  }
  $('vehicle-count').textContent = `${data.vehicles.length} ${data.vehicles.length===1?'vehicle':'vehicles'}`;
}
$('view-result').addEventListener('click',()=>{
  if($('result-panel').hidden) return;
  $('results-title').focus({preventScroll:true});
  $('results-title').scrollIntoView({block:'start'});
});
$('search-form').addEventListener('submit',event=>{event.preventDefault();render($('query').value);});
$('reset').addEventListener('click',()=>{$('query').value='';render();$('query').focus();});
render();
(async()=>{
  try {
    const ratingsRequest=fetch('./data/ev-range-ca.json')
      .then(response=>response.ok ? response.json() : null).catch(()=>null);
    const response=await fetch('./data/inventory.json.gz',{cache:'no-store'});
    if(!response.ok) throw new Error(`Saved inventory request failed (${response.status}).`);
    const bytes=new Uint8Array(await response.arrayBuffer());
    let text;
    if(bytes[0]===0x1f && bytes[1]===0x8b) {
      if(typeof DecompressionStream==='undefined') throw new Error('This browser cannot open the compressed inventory. Please use a current version of Safari, Chrome, Edge or Firefox, or open the official Myers inventory below.');
      text=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } else {
      // Some hosts apply Content-Encoding and the browser has already decoded gzip.
      text=new TextDecoder().decode(bytes);
    }
    const data=JSON.parse(text);
    if(!data || !Array.isArray(data.vehicles) || data.vehicles.some(v=>!v || typeof v!=='object')) throw new Error('The inventory file has an unexpected format.');
    const rangeData=await ratingsRequest;
    if(rangeData?.market==='CA' && Array.isArray(rangeData.ratings)) canadianEvRatings=rangeData.ratings;
    inventoryLoading=false;inventory=data;updateHealth(data);initializeComparison();initializePreferences();render();
    const requestedStock=new URL('https://local.invalid/'+(window.location.search || '')).searchParams.get('stock');
    if(requestedStock){$('query').value=requestedStock;render(requestedStock);}
  } catch(error) {
    inventoryLoading=false;
    $('health-dot').className='dot error';$('health-title').textContent='Inventory could not be loaded';$('health-detail').textContent='No data is being represented as current.';
    $('compare-status').textContent='Comparison is unavailable until inventory can be loaded.';$('vehicle-count').textContent='Unavailable';$('coverage').hidden=false;$('refresh-warning').hidden=false;$('refresh-warning').textContent='Saved inventory is unavailable. Please reload or open the official Myers inventory below.';
    $('coverage').hidden=false;$('refresh-diagnostic').hidden=false;$('refresh-diagnostic').textContent=error.message;render();preferenceReadyStatus();
  }
})();
