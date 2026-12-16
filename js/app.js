(() => {
  'use strict';
  const cfg = window.CATALOG_CONFIG || {};
  let pageSize = 24;
  const state = { products: [], categories: [], settings: {}, reviews: [], dataSignature: '', reviewsSignature: '', category: 'Todas', mainCategory: 'Todas', query: '', brand: '', minPrice: '', maxPrice: '', sort: 'featured', page: 1, sheetMode: false, currentProduct: null };
  const $ = (id) => document.getElementById(id);
  const cleanKey = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const catalogToolbar = document.querySelector('.catalog-toolbar');
  const productGrid = $('product-grid');
  let productsVisible = false;
  let toolbarFramePending = false;
  const motionObserver = 'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) { entry.target.classList.add('motion-visible'); motionObserver.unobserve(entry.target); }
    }), { threshold: 0.08, rootMargin: '0px 0px -24px 0px' })
    : null;

  function observeMotion(scope = document) {
    const items = scope.querySelectorAll('.motion-reveal:not(.motion-visible)');
    items.forEach((item, index) => {
      item.style.setProperty('--motion-delay', `${Math.min(index, 7) * 35}ms`);
      if (motionObserver) motionObserver.observe(item);
      else item.classList.add('motion-visible');
    });
  }

  function nextProductsVisible(current, gridTop, viewportHeight) {
    if (!current && gridTop <= viewportHeight - 12) return true;
    if (current && gridTop >= viewportHeight + 12) return false;
    return current;
  }

  function updateToolbarBoundary() {
    if (!catalogToolbar || !productGrid) return;
    if (!productGrid.querySelector('.product-card')) {
      productsVisible = false;
      catalogToolbar.classList.remove('is-products-visible');
      catalogToolbar.inert = false;
      return;
    }
    const gridTop = productGrid.getBoundingClientRect().top;
    productsVisible = nextProductsVisible(productsVisible, gridTop, window.innerHeight);
    catalogToolbar.classList.toggle('is-products-visible', productsVisible);
    catalogToolbar.inert = productsVisible;
  }

  function scheduleToolbarBoundary() {
    if (toolbarFramePending) return;
    toolbarFramePending = true;
    requestAnimationFrame(() => {
      updateToolbarBoundary();
      toolbarFramePending = false;
    });
  }

  window.addEventListener('scroll', scheduleToolbarBoundary, { passive: true });
  window.addEventListener('resize', scheduleToolbarBoundary, { passive: true });
  updateToolbarBoundary();

  document.querySelectorAll('.section-heading, .value-band, .contact-section > div, .catalog-meta, .pagination, .price-note, .site-footer').forEach(item => item.classList.add('motion-reveal'));
  observeMotion();

  function csvRows(text) {
    const rows = []; let row = []; let field = ''; let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) { if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (ch === '"') quoted = false; else field += ch; }
      else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field.replace(/\r$/, '')); if (row.some(x => x.trim())) rows.push(row); row = []; field = ''; }
      else field += ch;
    }
    row.push(field.replace(/\r$/, '')); if (row.some(x => x.trim())) rows.push(row);
    if (!rows.length) return [];
    const headers = rows.shift().map(x => x.replace(/^\uFEFF/, '').trim());
    return rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
  }
  const get = (obj, name) => { const target = cleanKey(name); const key = Object.keys(obj || {}).find(k => cleanKey(k) === target); return key ? obj[key] : ''; };
  async function readUrl(url) { const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}_=${Date.now()}`, { cache: 'no-store' }); if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.text(); }
  async function readDataset() {
    if (cfg.catalogEndpoint) {
      state.sheetMode = true;
      return readJsonp(cfg.catalogEndpoint, 'catalog');
    }
    const hasSheet = Boolean(cfg.productsCsv && cfg.categoriesCsv && cfg.settingsCsv);
    state.sheetMode = hasSheet;
    if (hasSheet) {
      const [p, c, s] = await Promise.all([readUrl(cfg.productsCsv), readUrl(cfg.categoriesCsv), readUrl(cfg.settingsCsv)]);
      return { products: csvRows(p), categories: csvRows(c), settings: csvRows(s), live: true };
    }
    const [p, c, s] = await Promise.all([fetch(cfg.localProducts).then(r => r.json()), fetch(cfg.localCategories).then(r => r.json()), fetch(cfg.localSettings).then(r => r.json())]);
    return { products: p, categories: c, settings: s, live: false };
  }
  function readJsonp(endpoint, kind) {
    return new Promise((resolve,reject)=>{
      const callback=`__trifusion${kind==='catalog'?'Catalog':'Reviews'}${Date.now()}${Math.random().toString(36).slice(2,7)}`;
      const timer=setTimeout(()=>finish(new Error('Tiempo de espera agotado al leer Sheets.')),15000);
      const script=document.createElement('script');
      function finish(error,value){clearTimeout(timer);delete window[callback];script.remove();error?reject(error):resolve(value);}
      window[callback]=payload=>finish(null,kind==='catalog'?{products:payload.products||[],categories:payload.categories||[],settings:payload.settings||[],live:true}:payload);
      script.onerror=()=>finish(new Error('No se pudo conectar con Google Sheets.'));
      script.src=`${endpoint}${endpoint.includes('?')?'&':'?'}catalog=${kind==='catalog'?'1':'0'}&callback=window.${callback}&_=${Date.now()}`;
      document.head.appendChild(script);
    });
  }
  function parsePrice(v) { if (typeof v === 'number') return v; const n = Number(String(v || '').replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}(?:\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; }
  function normalizeProduct(p) {
    const active = get(p, 'Publicar') || get(p, 'Activo (S/N)') || get(p, 'Activo') || 'Sí';
    const url = get(p, 'URL de imagen') || get(p, 'Imagen Omega') || get(p, 'Imagen URL') || p.image || '';
    const name = get(p, 'Producto') || get(p, 'Producto Omega') || p.name || '';
    const description = get(p, 'Descripción') || get(p, 'Descripción Omega') || p.description || '';
    const prefix = name.match(/^([A-Za-z][A-Za-z0-9 &.]+?)\s*[-–]\s*(.+)$/);
    const details = `${name} ${description}`;
    const modelMatch = details.match(/\b([A-Z]{1,5}[\w-]*\d[\w-]*|\d{2,}[A-Z][\w-]*)\b/);
    return { id: get(p, 'ID catálogo') || p.id || get(p, 'ID Omega') || Math.random().toString(36).slice(2), category: get(p, 'Categoría') || p.category || '', name: name || get(p, 'Producto Omega') || p.name || '', brand: get(p, 'Marca') || get(p,'Marca Omega') || p.brand || prefix?.[1]?.trim() || '', model: get(p, 'Modelo') || get(p,'Modelo Omega') || p.model || modelMatch?.[1] || '', warranty: '', description: description || get(p, 'Descripción Omega') || p.description || '', price: parsePrice(get(p, 'Precio RD$') || get(p,'Precio Omega') || get(p, 'Precio') || p.price), image: normalizeImage(url || get(p,'Imagen Omega')), source: get(p, 'URL ficha Omega') || p.source || '', sku: get(p, 'SKU Omega') || p.sku || '', active: !['no', 'false', '0', 'inactivo'].includes(cleanKey(active)) };
  }
  function normalizeImage(url) {
    const u = String(url || '').trim(); if (!u) return '';
    const id = u.match(/(?:drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*?id=))([\w-]{15,})/);
    return id ? `https://drive.google.com/uc?export=view&id=${id[1]}` : u;
  }
  function mapSettings(input) {
    if (Array.isArray(input)) return Object.fromEntries(input.map(r => [get(r, 'Clave'), get(r, 'Valor')]).filter(x => x[0]));
    return input || {};
  }
  function seasonFor(date = new Date()) {
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Santo_Domingo',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(date);
    const part=type=>Number(parts.find(p=>p.type===type)?.value||0);
    const year=part('year'),m=part('month')-1,d=part('day');
    const easter = easterDate(year); const palm = new Date(easter); palm.setDate(palm.getDate() - 7);
    const today = new Date(year, m, d);
    if ((m === 10 && d >= 30) || m === 11 || (m === 0 && d <= 6)) return ['navidad', '#9b3d46', '#28745a', 'Navidad en Trifusion'];
    if (today >= palm && today <= easter) return ['semana-santa', '#715879', '#b18a50', 'Semana Santa en RD'];
    if ((m === 0 && d >= 20 && d <= 26) || (m === 1 && d <= 27) || (m === 7 && d >= 10 && d <= 16) || (m === 10 && d >= 1 && d <= 6)) return ['patria', '#9b3042', '#234b84', 'Orgullo dominicano'];
    if ((m === 0 && d >= 7 && d < 20) || (m === 7 && d >= 1) || (m === 8 && d <= 20)) return ['escolar', '#345fa7', '#c28e31', 'Vuelta a clases'];
    if (m === 1 && d <= 14) return ['amor', '#a44762', '#d27a72', 'Un detalle para celebrar'];
    if (m === 4 && d >= 10 && d <= lastWeekdayOfMonth(year, 4, 0)) return ['madres', '#814970', '#bb796c', 'Especial para mamá'];
    if (m === 6 && d >= lastWeekdayOfMonth(year, 6, 0) - 7) return ['padres', '#276586', '#5d8391', 'Especial para papá'];
    if (m === 10 && d >= lastWeekdayOfMonth(year,10,5)-6 && d < 30) return ['ofertas', '#b25b33', '#d2a03c', 'Ofertas del mes'];
    return ['normal', '#00b8c7', '#1765c1', 'Tecnología para lo que viene'];
  }
  function easterDate(Y) { const a=Y%19,b=Math.floor(Y/100),c=Y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31)-1,day=((h+l-7*m+114)%31)+1;return new Date(Y,month,day); }
  function lastWeekdayOfMonth(year, month, day) { const dt=new Date(year,month+1,0); return dt.getDate()-((dt.getDay()-day+7)%7); }
  function applySeason(settings) {
    const root=document.documentElement;
    const art=$('season-decor');
    if (cleanKey(settings['Temporada automática']) === 'no') { root.dataset.season='normal'; if(art){art.innerHTML='';art.dataset.season='normal';} return; }
    const [name, c1, c2, label] = seasonFor(); root.dataset.season = name;
    root.style.setProperty('--brand', c1); root.style.setProperty('--blue', c2); root.style.setProperty('--green', c2);
    root.style.setProperty('--season', c1); root.style.setProperty('--season-2', c2);
    root.style.setProperty('--season-wash', `${c1}22`);
    if(art&&art.dataset.season!==name){art.dataset.season=name;art.innerHTML=seasonArtwork(name);}
  }
  function seasonArtwork(name){
    return '';
  }
  function setBrand(settings) {
    const name = settings['Nombre comercial'] || 'Trifusion Technologies'; const bits = name.toUpperCase().split(' ');
    $('brand-name').textContent = bits.slice(0, -1).join(' ') || 'TRIFUSION'; document.title = `Catálogo | ${name}`;
    const logo = settings['Logo URL']; if (logo) document.querySelectorAll('#brand-logo,.footer-brand img').forEach(i => { i.src = logo; });
    const phone = String(settings.WhatsApp || '18298725163').replace(/\D/g, ''); const general = `https://wa.me/${phone}?text=${encodeURIComponent('Hola, vi el catálogo de Trifusion Technologies y quiero asesoría.')}`;
    ['header-whatsapp','hero-whatsapp','value-contact','contact-whatsapp'].forEach(id => $(id).href = general);
    $('store-address').textContent = settings['Dirección'] || 'Alma Rosa II, Santo Domingo Este'; $('store-phone').textContent = `(${phone.slice(-10, -7)}) ${phone.slice(-7, -4)}-${phone.slice(-4)}`;
    $('instagram-link').href = settings.Instagram || 'https://www.instagram.com/trifusiontechnologies/'; $('location-link').href = settings['Ubicación Google'] || '#';
    $('price-note').textContent = settings['Nota de precios'] || 'Precios y disponibilidad sujetos a confirmación. Escríbenos para cotizar.';
    applySeason(settings);
  }
  function normalizeCategories(items) {
    if (!Array.isArray(items)) return [];
    return items.map(c => { const name=get(c,'Categoría')||c.category||''; return {name,major:get(c,'Familia principal')||get(c,'Categoría principal')||c.parentCategory||autoMajor(name),enabled:!['no','false','0'].includes(cleanKey(get(c,'Activa')||get(c,'Publicar categoría')||c.catalogEnabled||'Sí'))}; }).filter(c => c.name && !/^(computadora|desktop|laptop)$/i.test(cleanKey(c.name)));
  }
  function autoMajor(name) { const n=cleanKey(name); if(/arte y manualidades|maquina de coser/.test(n))return 'Arte y costura';if(/punto de venta/.test(n))return 'Punto de venta';if(/servidores|^redes$|adaptadores|switch|access points|router|patch|rollo utp/.test(n))return 'Redes y conectividad';if(/monitor|television|televisores|soportes/.test(n))return 'Monitores y soportes';if(/camara|nvr|dvr|seguridad/.test(n))return 'Seguridad';if(/accesorio de impresoras|consumibles|impresoras|scanner|cartucho|toner|tinta|laserjet|inyeccion|designjet/.test(n))return 'Impresión y consumibles';if(/ups|bateria|cargador fuente|regulador/.test(n))return 'Energía y protección';if(/celulares|tablet|smartwatch/.test(n))return 'Móviles y tablets';if(/partes|cpu|procesador|tarjeta madre|motherboard|power supply|tarjeta de video|case|abanico para cpu|disco duro|ssd/.test(n))return 'Componentes y repuestos';if(/muebles|silla|mesa|escritorio/.test(n))return 'Muebles y oficina';if(/software y licencias/.test(n))return 'Software';if(/señalizacion/.test(n))return 'Video y señalización';if(/aire acondicionado/.test(n))return 'Hogar y climatización';if(/motores y bicicletas/.test(n))return 'Movilidad eléctrica';if(/^promociones$/.test(n))return 'Ofertas';return 'Accesorios y periféricos'; }
  function productMajor(product,category){const n=cleanKey(product.name),c=cleanKey(product.category);if(/monitor|odyssey|display|soporte para tv/.test(n)||c==='monitor'||c==='television'||c==='soportes')return 'Monitores y soportes';if(/impresora|scanner|cartucho|toner|tinta/.test(n)||/impres|scanner|cartucho|toner|tinta/.test(c))return 'Impresión y consumibles';if(/ups|regulador|evr-/.test(n)||/^ups$|^bateria$|ups y baterias/.test(c))return 'Energía y protección';if(/camara|camera|nvr|dvr|cctv/.test(n)||/camara|nvr|seguridad/.test(c))return 'Seguridad';if(/router|switch|patch cable|rollo utp|antena|access point/.test(n)||/router|switch|red|access point|adaptador de red|patch/.test(c))return 'Redes y conectividad';if(category?.major==='Componentes y repuestos'||/cpu|procesador|motherboard|tarjeta madre|power supply|tarjeta de video|case|partes para computadora|abanico para cpu/.test(c))return 'Componentes y repuestos';if(/bocina|parlante|speaker|partybox|audifono|headphone/.test(n))return 'Audio y bocinas';return category?.major||autoMajor(product.category);}
  function isExcludedFullComputer(p){const c=cleanKey(p.category),n=String(p.name||'').trim();return /^(computadora|desktop|laptop)$/.test(c)||/^(?:[^-–]{0,50}[-–]\s*)?(?:laptop|notebook|desktop(?:\s+pc)?|portátil|all[- ]in[- ]one|computadora\s+(?:de escritorio|desktop|completa))\b/i.test(n);}
  function displayPrice(v) { return v == null ? 'Cotizar' : new Intl.NumberFormat('es-DO',{style:'currency',currency:'DOP',maximumFractionDigits:2}).format(v); }
  function productReviews(id) { return state.reviews.filter(r => String(r.productId) === String(id)); }
  function ratingLine(id) { const rows=productReviews(id); if(!rows.length)return '<span class="rating-empty">Sin reseñas todavía</span>';const avg=rows.reduce((s,r)=>s+r.rating,0)/rows.length;return `<span class="rating-line"><b>${avg.toFixed(1)} / 5</b><small>· ${rows.length} ${rows.length===1?'reseña':'reseñas'}</small></span>`; }
  function renderCategories() {
    const categoryMap=new Map(state.categories.map(c=>[c.name,c]));
    state.products.forEach(p=>{p.major=productMajor(p,categoryMap.get(p.category));});
    const active=state.products.filter(p=>p.active&&!isExcludedFullComputer(p)&&categoryMap.get(p.category)?.enabled!==false);
    const familyOrder=['Impresión y consumibles','Monitores y soportes','Energía y protección','Seguridad','Redes y conectividad'];
    const majors=[...new Set(active.map(p=>p.major))].sort((a,b)=>{const ai=familyOrder.indexOf(a),bi=familyOrder.indexOf(b);return (ai<0?99:ai)-(bi<0?99:bi)||a.localeCompare(b,'es');});
    const counts=Object.fromEntries(majors.map(m=>[m,active.filter(p=>p.major===m).length]));
    const main=$('main-category');main.innerHTML=`<option value="Todas">Todas las familias · ${active.length.toLocaleString('es-DO')}</option>${majors.map(m=>`<option value="${escapeHtml(m)}">${escapeHtml(m)} · ${counts[m]}</option>`).join('')}`;main.value=state.mainCategory;
    const subcats=[...new Set(active.filter(p=>state.mainCategory==='Todas'||p.major===state.mainCategory).map(p=>p.category))].sort((a,b)=>{const order=['impresoras y scanners','inyeccion','laserjet','designjet','scanner','monitor','ups','ups y baterias','tarjeta madre','cpu / procesadores','power supply','partes para computadora','nvr','camaras de seguridad','switch','access points'];const ai=order.indexOf(cleanKey(a)),bi=order.indexOf(cleanKey(b));return (ai<0?99:ai)-(bi<0?99:bi)||a.localeCompare(b,'es');});
    const sub=$('subcategory-select');const subCounts=Object.fromEntries(subcats.map(c=>[c,active.filter(p=>p.category===c).length]));sub.innerHTML=`<option value="Todas">Todas las subcategorías · ${subcats.reduce((n,c)=>n+subCounts[c],0)}</option>${subcats.map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)} · ${subCounts[c]}</option>`).join('')}`;if(subcats.includes(state.category))sub.value=state.category;else{state.category='Todas';sub.value='Todas';}
    main.onchange=e=>{state.mainCategory=e.target.value;state.category='Todas';state.page=1;renderCategories();renderProducts();};
    sub.onchange=e=>{state.category=e.target.value;state.page=1;renderProducts();};
  }
  function escapeHtml(v) { return String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
  function visibleProducts() {
    let list=state.products.filter(p=>p.active&&!isExcludedFullComputer(p)&&(state.mainCategory==='Todas'||p.major===state.mainCategory)&&(state.category==='Todas'||p.category===state.category));
    if(state.query){const terms=cleanKey(state.query).split(/\s+/).filter(Boolean);list=list.filter(p=>{const text=cleanKey(`${p.name} ${p.brand} ${p.model} ${p.major} ${p.category} ${p.description} ${p.sku}`);return terms.every(term=>text.includes(term));});}
    if(state.brand){const terms=cleanKey(state.brand).split(/\s+/).filter(Boolean);list=list.filter(p=>{const text=cleanKey(`${p.brand} ${p.model} ${p.name} ${p.sku}`);return terms.every(term=>text.includes(term));});}
    if(state.minPrice!=='')list=list.filter(p=>p.price!==null&&p.price>=Number(state.minPrice));
    if(state.maxPrice!=='')list=list.filter(p=>p.price!==null&&p.price<=Number(state.maxPrice));
    if(state.sort==='featured'){const rank=p=>{const n=cleanKey(p.name),c=cleanKey(p.category),consumable=/tinta|toner|cartucho|ribbon|cinta|rollo|papel|etiqueta|cable|fuente|cabezal|printhead|mantenimiento/.test(n);if(!consumable&&(/impresoras y scanners|inyeccion|laserjet|designjet|^scanner$/.test(c)||(/impresora|printer|scanner/.test(n)&&!/para impresora/.test(n))))return 0;if(c==='monitor'||(/monitor/.test(n)&&!/soporte|brazo|cable|switch|splitter/.test(n)))return 1;if(/ups y baterias|^ups$|^bateria$/.test(c)||/\bups\b|regulador|evr-/.test(n))return 2;if(/nvr|dvr|camara|cctv/.test(n)||/camaras de seguridad|^nvr$/.test(c))return 3;if(/switch|access point/.test(n)||/switch|access points/.test(c))return 4;return 5;};list.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'es'));}
    if(state.sort==='price-asc')list.sort((a,b)=>(a.price??Infinity)-(b.price??Infinity));
    if(state.sort==='price-desc')list.sort((a,b)=>(b.price??-Infinity)-(a.price??-Infinity));
    if(state.sort==='name')list.sort((a,b)=>a.name.localeCompare(b.name,'es'));
    return list;
  }
  function renderProducts(animate = true) {
    const all=visibleProducts();const pages=Math.max(1,Math.ceil(all.length/pageSize));state.page=Math.min(state.page,pages);
    const start=(state.page-1)*pageSize;const page=all.slice(start,start+pageSize);$('result-count').textContent=`${all.length.toLocaleString('es-DO')} ${all.length===1?'producto':'productos'} · página ${state.page} de ${pages}`;
    $('empty-state').hidden=all.length>0;
    const grid=$('product-grid');
    if(motionObserver)grid.querySelectorAll('.motion-reveal').forEach(item=>motionObserver.unobserve(item));
    grid.innerHTML=page.map((p,i)=>{
      const initial=escapeHtml((p.category||p.name).slice(0,2).toUpperCase());
      const img=p.image?`<img loading="lazy" src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='grid'">`:'';
      const wa=`https://wa.me/${String(state.settings.WhatsApp||'18298725163').replace(/\D/g,'')}?text=${encodeURIComponent(`Hola, me interesa ${p.name}${p.price!=null?` (precio visto: ${displayPrice(p.price)})`:''}.`)}`;
      return `<article class="product-card${animate?' motion-reveal':' no-entry-motion'}" data-index="${start+i}" tabindex="0" role="button" aria-label="Ver ${escapeHtml(p.name)}"><div class="product-visual"><span class="product-type">${escapeHtml(p.category||'Tecnología')}</span><span class="product-index">${String(start+i+1).padStart(2,'0')}</span>${img}<div class="no-image">${initial}</div></div><div class="product-info"><span class="product-category">${escapeHtml(p.category||'Selección')}</span><h3 class="product-name">${escapeHtml(p.name)}</h3><div class="card-rating">${ratingLine(p.id)}</div><div class="product-bottom"><span class="product-price">${displayPrice(p.price)}</span><a class="product-detail" href="${wa}" target="_blank" rel="noopener" aria-label="Consultar ${escapeHtml(p.name)}" onclick="event.stopPropagation()">↗</a></div></div></article>`;
    }).join('');
    if(animate)observeMotion(grid);
    grid.querySelectorAll('.product-card').forEach(card=>{const open=()=>openProduct(page[Number(card.dataset.index)-start]);card.addEventListener('click',open);card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open();}})});
    renderPagination(pages);
    scheduleToolbarBoundary();
  }
  function renderPagination(pages) {
    const nav=$('pagination');if(pages<=1){nav.innerHTML='';return;}
    const nums=new Set([1,pages,state.page-1,state.page,state.page+1].filter(x=>x>=1&&x<=pages));const seq=[...nums].sort((a,b)=>a-b);let html=`<button class="page-button" data-page="${state.page-1}" ${state.page===1?'disabled':''} aria-label="Página anterior">←</button>`;let prev=0;seq.forEach(n=>{if(n-prev>1)html+='<span class="page-gap">…</span>';html+=`<button class="page-button ${n===state.page?'active':''}" data-page="${n}">${n}</button>`;prev=n;});html+=`<button class="page-button" data-page="${state.page+1}" ${state.page===pages?'disabled':''} aria-label="Página siguiente">→</button>`;nav.innerHTML=html;nav.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>{const n=Number(b.dataset.page);if(n>=1&&n<=pages){state.page=n;renderProducts();$('catalogo').scrollIntoView({behavior:'smooth',block:'start'});}}));
  }
  function openProduct(p) {
    if(!p)return;state.currentProduct=p;const image=$('modal-image');image.src=p.image||'assets/logo.jpg';image.alt=p.name;$('modal-category').textContent=p.category;$('modal-title').textContent=p.name;$('modal-title').title=p.name;$('modal-brand').textContent=p.brand||'—';$('modal-model').textContent=p.model||'—';const coverage=String(state.settings['Cobertura de garantía']||'En funcionamiento; no cubre daños físicos.').split(/[;·]/).map(value=>value.replace(/[.]$/,'').trim()).filter(Boolean);$('modal-warranty').querySelector('span').textContent=coverage[0]||'En funcionamiento';$('modal-warranty').querySelector('small').textContent=(coverage.slice(1).join(' · ')||'No cubre daños físicos')+'.';$('modal-description').textContent=cleanDescription(p.description,p.name);renderProductHighlights(p);$('modal-price').textContent=displayPrice(p.price);updateProductRating(p);
    const phone=String(state.settings.WhatsApp||'18298725163').replace(/\D/g,'');$('modal-quote').href=`https://wa.me/${phone}?text=${encodeURIComponent(`Hola, quiero cotizar ${p.name}${p.price!=null?` (vi ${displayPrice(p.price)})`:''}.`)}`;$('product-modal').classList.add('open');$('product-modal').setAttribute('aria-hidden','false');document.body.style.overflow='hidden';
  }
  function cleanDescription(description,name){
    const text=String(description||'').replace(/<[^>]*>/g,' ')
      .replace(/registrar equipo[^.]*\.?/ig,' ')
      .replace(/(?:\+?1\s*)?801[\s.-]*937[\s.-]*9075/ig,' ')
      .replace(/garant[ií]a directa en cricut[^.]*\.?/ig,' ')
      .replace(/centroxpert[^.]*\.?/ig,' ')
      .replace(/(?:^|[.!?]\s*)[^.!?]*garant[ií]a[^.!?]*(?:[.!?]|$)/ig,' ')
      .replace(/\b\d[\d,.]*\s*(?:hojas|p[aá]ginas)\b[^.]*\.?/ig,' ')
      .replace(/volumen recomendado[^.]*\.?/ig,' ')
      .replace(/lo que ocurra primero[^.]*\.?/ig,' ')
      .replace(/\s+/g,' ').replace(/^[,;·\s]+|[,;·\s]+$/g,'').trim();
    if(!text||cleanKey(text)===cleanKey(name))return 'Consulta con nuestro equipo sobre las características, compatibilidad y disponibilidad de este equipo.';
    return text;
  }
  function renderProductHighlights(product){
    const list=$('modal-highlights');list.replaceChildren();
    const text=`${product.name||''} ${product.description||''}`;
    const patterns=[
      ['Tamaño',/\b\d{1,2}(?:[.,]\d)?\s?(?:"|″|pulg(?:adas?)?)(?=\s|,|\)|$)/ig],
      ['Resolución',/\b(?:\d{3,4}\s?[x×]\s?\d{3,4}|4K|UHD|FHD|QHD|WQHD|HD)\b/ig],
      ['Frecuencia',/\b\d{2,3}\s?Hz\b/ig],
      ['Memoria',/\b(?:DDR[3-5]|\d+\s?GB(?:\s?(?:RAM|GDDR[0-9X]*))?)\b/ig],
      ['Capacidad',/\b\d+(?:[.,]\d+)?\s?(?:TB|GB|MB)\b/ig],
      ['Potencia',/\b\d+(?:[.,]\d+)?\s?(?:W|VA|KVA)\b/ig],
      ['Resolución de impresión',/\b\d{3,5}\s?DPI\b/ig],
      ['Velocidad',/\b\d+(?:[.,]\d+)?\s?(?:PPM|IPM|MM\/S)\b/ig],
      ['Conexiones',/\b(?:HDMI\s?\d?(?:\.\d)?|DISPLAYPORT\s?\d?(?:\.\d)?|USB(?:-C)?|WI-?FI|BLUETOOTH|VGA|RJ-?45|ETHERNET)\b/ig],
      ['Impresión',/\b(?:LÁSER|LASER|INYECCIÓN|INKJET|MULTIFUNCIONAL|ESCÁNER|SCANNER|TÉRMICA|TÉRMICO)\b/ig]
    ];
    const found=new Set();
    for(const [label,pattern] of patterns){const matches=[...text.matchAll(pattern)].map(m=>m[0].trim());const unique=[...new Set(matches.map(v=>v.toUpperCase()))];if(!unique.length)continue;const value=unique.slice(0,4).join(' · ');const key=`${label}:${value}`;if(found.has(key))continue;found.add(key);const item=document.createElement('li');const strong=document.createElement('strong');strong.textContent=label;const span=document.createElement('span');span.textContent=value;item.append(strong,span);list.append(item);}
    list.hidden=!list.children.length;
  }
  function updateProductRating(p) { const rows=productReviews(p.id);const avg=rows.length?rows.reduce((s,r)=>s+r.rating,0)/rows.length:0;$('modal-rating-value').textContent=rows.length?`${avg.toFixed(1)} / 5`:'Sin reseñas';$('modal-rating-count').textContent=rows.length?`${rows.length} ${rows.length===1?'opinión publicada':'opiniones publicadas'}`:'Todavía sin opiniones';$('review-status').textContent='Las calificaciones ayudan a otros clientes.';$('review-form').querySelector('button[type="submit"]').disabled=!(cfg.reviewsEndpoint||cfg.catalogEndpoint); }
  function loadReviews() {
    const endpoint=cfg.reviewsEndpoint||cfg.catalogEndpoint;if(!endpoint)return Promise.resolve();
    return readJsonp(endpoint,'reviews').then(data=>{const reviews=Array.isArray(data.reviews)?data.reviews.map(r=>({productId:r.productId||r['ID catálogo'],rating:Number(r.rating||r['Puntuación']),name:r.name||'',comment:r.comment||''})).filter(r=>r.productId&&r.rating>=1&&r.rating<=5):[];const signature=JSON.stringify(reviews);if(signature===state.reviewsSignature)return;state.reviews=reviews;state.reviewsSignature=signature;renderProducts(false);if(state.currentProduct)updateProductRating(state.currentProduct);}).catch(()=>{});
  }
  function closeModal(){ $('product-modal').classList.remove('open');$('product-modal').setAttribute('aria-hidden','true');document.body.style.overflow=''; }
  function updateSync() {}
  async function load(initial=false) {
    try {
      const data=await readDataset();
      const products=data.products.map(normalizeProduct).filter(p=>p.name);
      const categories=normalizeCategories(data.categories);
      const settings=mapSettings(data.settings);
      const signature=JSON.stringify([products,categories,settings]);
      updateSync(data.live);
      if(!initial&&signature===state.dataSignature)return;
      const previous=state.products.length;
      state.products=products;state.categories=categories;state.settings=settings;state.dataSignature=signature;
      if(!initial&&previous!==state.products.length)state.page=1;
      setBrand(state.settings);renderCategories();renderProducts();$('year').textContent=new Date().getFullYear();if(initial)loadReviews();
    } catch(err) { updateSync(state.sheetMode,true); console.warn('No se pudo leer el catálogo configurado:',err); }
  }
  $('search').addEventListener('input',e=>{state.query=e.target.value;state.page=1;if(state.query.trim()&&(state.mainCategory!=='Todas'||state.category!=='Todas')){state.mainCategory='Todas';state.category='Todas';renderCategories();}renderProducts(false);renderSuggestions();});
  $('search').addEventListener('focus',()=>{if(state.query.length>1)renderSuggestions();});
  $('clear-search').addEventListener('click',()=>{$('search').value='';state.query='';$('search-suggestions').hidden=true;state.page=1;renderProducts(false);$('search').focus();});
  document.addEventListener('click',e=>{if(!e.target.closest('.search-area'))$('search-suggestions').hidden=true;});
  function renderSuggestions(){
    const box=$('search-suggestions'),q=cleanKey(state.query);if(q.length<2){box.hidden=true;return;}
    const categoryHits=state.categories.filter(c=>c.enabled&&cleanKey(`${c.name} ${c.major}`).includes(q)).slice(0,3);
    const terms=q.split(/\s+/).filter(Boolean);const productHits=state.products.filter(p=>p.active&&terms.every(term=>cleanKey(`${p.name} ${p.brand} ${p.model} ${p.category} ${p.description} ${p.sku}`).includes(term))).slice(0,5);
    if(!categoryHits.length&&!productHits.length){box.hidden=true;return;}
    box.innerHTML=[...categoryHits.map(c=>`<button type="button" class="suggestion-row" data-sub="${escapeHtml(c.name)}"><span class="suggestion-symbol">▦</span><span><b>${escapeHtml(c.name)}</b><small>Subcategoría · ${escapeHtml(c.major)}</small></span><span>↗</span></button>`),...productHits.map(p=>`<button type="button" class="suggestion-row" data-product="${escapeHtml(p.id)}"><span class="suggestion-thumb">${p.image?`<img src="${escapeHtml(p.image)}" alt="">`:'✳'}</span><span><b>${escapeHtml(p.name)}</b><small>${escapeHtml(p.category)} · ${displayPrice(p.price)}</small></span><span>↗</span></button>`)].join('');box.hidden=false;
    box.querySelectorAll('[data-sub]').forEach(b=>b.addEventListener('pointerdown',e=>{e.preventDefault();state.category=b.dataset.sub;state.mainCategory=state.categories.find(c=>c.name===state.category)?.major||'Todas';state.query='';$('search').value='';box.hidden=true;state.page=1;renderCategories();renderProducts();}));
    box.querySelectorAll('[data-product]').forEach(b=>b.addEventListener('pointerdown',e=>{e.preventDefault();const p=state.products.find(x=>String(x.id)===b.dataset.product);box.hidden=true;openProduct(p);}));
  }
  $('advanced-toggle').addEventListener('click',()=>{const panel=$('advanced-filters');panel.hidden=!panel.hidden;$('advanced-toggle').setAttribute('aria-expanded',String(!panel.hidden));$('advanced-toggle').querySelector('span').textContent=panel.hidden?'+':'−';});
  ['brand-filter','price-min','price-max'].forEach(id=>$(id).addEventListener('input',()=>{state.brand=$('brand-filter').value;state.minPrice=$('price-min').value;state.maxPrice=$('price-max').value;state.page=1;renderProducts(false);}));
  $('page-size').addEventListener('change',e=>{pageSize=Number(e.target.value);state.page=1;renderProducts();});
  $('clear-filters').addEventListener('click',()=>{state.query='';state.brand='';state.minPrice='';state.maxPrice='';state.mainCategory='Todas';state.category='Todas';$('search').value='';$('brand-filter').value='';$('price-min').value='';$('price-max').value='';$('main-category').value='Todas';$('subcategory-select').value='Todas';state.page=1;renderCategories();renderProducts();});
  $('sort').addEventListener('change',e=>{state.sort=e.target.value;state.page=1;renderProducts();});
  $('review-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget;if(!(cfg.reviewsEndpoint||cfg.catalogEndpoint)||!state.currentProduct)return;const button=form.querySelector('button[type="submit"]');button.disabled=true;$('review-status').textContent='Enviando tu calificación…';const values=new FormData(form);const body=new URLSearchParams({productId:String(state.currentProduct.id),productName:state.currentProduct.name,name:String(values.get('name')||''),rating:String(values.get('rating')||5),comment:String(values.get('comment')||''),website:String(values.get('website')||'')});try{await fetch(cfg.reviewsEndpoint||cfg.catalogEndpoint,{method:'POST',mode:'no-cors',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body});form.reset();$('review-status').textContent='¡Gracias! Tu calificación quedará pendiente de revisión.';}catch(_){$('review-status').textContent='No se pudo enviar. Inténtalo de nuevo más tarde.';button.disabled=false;}});
  $('product-modal').querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',closeModal));document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
  load(true).then(()=>{const seconds=Math.max(30,Number(cfg.refreshSeconds||60));setInterval(()=>{load(false);loadReviews();},seconds*1000);setInterval(()=>applySeason(state.settings),60000);});
})();


