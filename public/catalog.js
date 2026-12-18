const WHATSAPP_NUMBER = "5491171432836";
const products = [
  // FREE FIRE - DIAMANTES
  ...[
    ["110 + bono", "0.76", 1350], ["341 + bono", "2.25", 3990], ["572 + bono", "3.70", 6490],
    ["1.166 + bono", "7.10", 12490], ["2.398 + bono", "14.00", 24490], ["6.160 + bono", "35.80", 62490]
  ].map(([name, usdt, ars]) => ({game:"Free Fire", category:"Diamantes", name, usdt, ars})),
  // FREE FIRE - TARJETAS
  ...[
    ["Tarjeta básica", "0.39", 680], ["Tarjeta semanal", "1.62", 2820], ["Tarjeta mensual", "7.55", 13140]
  ].map(([name, usdt, ars]) => ({game:"Free Fire", category:"Tarjetas", name, usdt, ars})),
  // FREE FIRE - SUBIDA DE NIVEL
  ...[
    ["Subida a nivel 6", "0.31", 540], ["Subida a nivel 10", "0.46", 800], ["Subida a nivel 15", "0.46", 800],
    ["Subida a nivel 20", "0.46", 800], ["Subida a nivel 25", "0.46", 800], ["Subida a nivel 30", "0.74", 1290]
  ].map(([name, usdt, ars]) => ({game:"Free Fire", category:"Subida de nivel", name, usdt, ars})),

  // ROBLOX: +18 y U18 solo donde Central One ofrece ambas categorías.
  ...[
    [100,"0.90",1550,true],[200,"1.75",3050,true],[300,"2.60",4500,false],[400,"3.45",6000,true],
    [500,"4.20",7300,true],[600,"5.10",8850,false],[700,"5.95",10350,false],[800,"6.75",11750,true],
    [900,"7.60",13200,false],[1000,"8.25",14350,true],[1100,"9.20",16000,false],[1200,"10.05",17500,false],
    [1300,"11.10",19300,false],[1400,"11.95",20800,false],[1500,"12.40",21600,false],[1600,"13.65",23750,false],
    [1700,"14.25",24800,true],[1800,"15.05",26200,false],[1900,"16.25",28300,false],[2000,"16.50",28700,true],
    [2100,"17.55",30550,false],[2200,"18.40",32000,false],[2300,"19.25",33500,false],[2400,"20.05",34900,false],
    [2500,"20.60",35850,true],[3000,"24.75",43050,false],[3500,"28.85",50200,false],[4000,"32.95",57350,false],
    [4500,"39.50",68750,true],[5000,"41.20",71700,true]
  ].flatMap(([amount,usdt,ars,hasU18]) => [
    {game:"Roblox", category:"Robux", name:`${Number(amount).toLocaleString("es-AR")} Robux`, variant:"+18", usdt, ars},
    ...(hasU18 ? [{game:"Roblox", category:"Robux", name:`${Number(amount).toLocaleString("es-AR")} Robux`, variant:"U18", usdt, ars}] : [])
  ]),

  // BLOOD STRIKE
  ...[
    [51,"0.45",800],[105,"0.80",1400],[210,"1.50",2600],[320,"2.30",4000],[540,"3.80",6600],
    [640,"4.50",7850],[645,"4.55",7900],[750,"5.30",9200],[860,"6.00",10450],[965,"6.80",11850],
    [1100,"7.50",13050],[2260,"14.70",25600],[3360,"20.80",36200],[5800,"36.92",64250]
  ].map(([amount,usdt,ars]) => ({game:"Blood Strike", category:"Golds", name:`${Number(amount).toLocaleString("es-AR")} Golds`, usdt, ars})),

  // PUBG MOBILE - UC Y PASES
  ...[
    ["60 UC","0.94",1640],["325 UC","4.67",8130],["660 UC","9.30",16180],["1.800 UC","23.96",41690],
    ["3.850 UC","46.83",81480],["8.100 UC","94.82",164990]
  ].map(([name,usdt,ars]) => ({game:"PUBG Mobile", category:"UC", name, usdt, ars})),
  ...[
    ["Prime 6 meses","5.45",9500],["Prime 12 meses","10.92",19000],
    ["Prime Plus 6 meses","54.20",94300],["Prime Plus 12 meses","109.10",189830]
  ].map(([name,usdt,ars]) => ({game:"PUBG Mobile", category:"Pases", name, usdt, ars})),

  // MOBILE LEGENDS GLOBAL
  ...[
    [112,"1.60",2800],[172,"2.70",4700],[257,"3.90",6800],[275,"4.10",7150],[344,"5.30",9250],
    [430,"6.60",11500],[565,"8.35",14500],[792,"11.75",20450],[964,"14.30",24900],
    [1136,"16.95",29500],[1498,"22.35",38900],[2539,"36.60",63700],[3073,"44.35",77200],
    [4032,"57.40",99900],[5100,"72.85",126750]
  ].map(([amount,usdt,ars]) => ({game:"Mobile Legends Global", category:"Diamantes", name:`${Number(amount).toLocaleString("es-AR")} diamantes`, usdt, ars, note:"Requiere Player ID y Zone ID"})),

  // DELTA FORCE GLOBAL
  ...[
    [300,"4.49",7810],[420,"6.30",10960],[680,"8.97",15610],[1280,"18.03",31370],
    [1680,"22.52",39180],[3280,"45.00",78300],[6480,"89.77",156200]
  ].map(([amount,usdt,ars]) => ({game:"Delta Force Global", category:"Coins · PIN", name:`${Number(amount).toLocaleString("es-AR")} Coins`, usdt, ars, note:"Entrega mediante PIN"}))
];

const countrySelect = document.getElementById("country");
const gameSelect = document.getElementById("game");
const catalog = document.getElementById("catalog");
const emptyState = document.getElementById("empty-state");
const currencyNote = document.getElementById("currency-note");

// Identificadores visuales originales para reconocer cada juego en el catálogo.
const gameLogos = {
  "Free Fire": {src:"/images/logos/free-fire.svg", alt:"Free Fire"},
  "Roblox": {src:"/images/logos/roblox.svg", alt:"Roblox"},
  "Blood Strike": {src:"/images/logos/blood-strike.svg", alt:"Blood Strike"},
  "PUBG Mobile": {src:"/images/logos/pubg-mobile.svg", alt:"PUBG Mobile"},
  "Mobile Legends Global": {src:"/images/logos/mobile-legends.svg", alt:"Mobile Legends"},
  "Delta Force Global": {src:"/images/logos/delta-force.svg", alt:"Delta Force"}
};

function makeCard(product, country) {
  const card = document.createElement("article");
  card.className = "product-card";
  const badge = product.variant ? `<span class="variant ${product.variant === "U18" ? "u18" : "adult"}">${product.variant}</span>` : "";
  const localPrice = country === "Argentina" && product.ars != null
    ? `<p class="local-price">${new Intl.NumberFormat("es-AR", {style:"currency",currency:"ARS",maximumFractionDigits:0}).format(product.ars)} <small>ARS</small></p>`
    : `<p class="local-price muted-price">${country === "Argentina" ? "Precio local" : "Equivalente local"} <small>a confirmar</small></p>`;
  const logo = gameLogos[product.game];
  card.innerHTML = `
    <div class="card-top"><img class="product-game-logo" src="${logo.src}" alt="${logo.alt}" loading="lazy"><span class="category">${product.category}</span>${badge}</div>
    <h3>${product.name}</h3>
    <p class="usdt-price">${product.usdt} <small>USDT</small></p>
    ${localPrice}
    ${product.note ? `<p class="product-note">${product.note}</p>` : ""}
    <button class="order-button" type="button">Pedir <span>↗</span></button>`;
  card.querySelector("button").addEventListener("click", () => {
    const methods = country === "Argentina" ? "Binance o Mercado Pago por transferencia manual" : "Binance (USDT)";
    const message = `Hola, quiero pedir una recarga en LUXZ GLOBAL CENTER. País: ${country}. Juego: ${product.game}. Producto: ${product.name}${product.variant ? ` (${product.variant})` : ""}. Precio publicado: ${product.usdt} USDT${country === "Argentina" ? ` / ${new Intl.NumberFormat("es-AR").format(product.ars)} ARS` : ""}. Método de pago a coordinar: ${methods}. ¿Me confirman disponibilidad y los pasos para completar el pedido?`;
    window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  });
  return card;
}

function renderCatalog() {
  const country = countrySelect.value;
  const game = gameSelect.value;
  const visible = products.filter(product => game === "Todos" || product.game === game);
  catalog.innerHTML = "";
  currencyNote.textContent = country === "Argentina"
    ? "Argentina: se muestran los precios en USDT y pesos argentinos."
    : `${country}: se muestran precios en USDT; el equivalente en moneda local se confirma por WhatsApp.`;
  const games = [...new Set(visible.map(product => product.game))];
  for (const gameName of games) {
    const section = document.createElement("section");
    section.className = "game-section";
    const heading = document.createElement("div");
    heading.className = "game-heading";
    const logo = gameLogos[gameName];
    heading.innerHTML = `<img class="game-logo" src="${logo.src}" alt="${logo.alt}" loading="lazy"><div class="game-heading-title"><h2>${gameName}</h2><span class="item-count">${visible.filter(p => p.game === gameName).length} productos</span></div>`;
    const grid = document.createElement("div");
    grid.className = "product-grid";
    visible.filter(product => product.game === gameName).forEach(product => grid.appendChild(makeCard(product, country)));
    section.append(heading, grid);
    catalog.appendChild(section);
  }
  emptyState.hidden = visible.length > 0;
}

countrySelect.addEventListener("change", renderCatalog);
gameSelect.addEventListener("change", renderCatalog);
document.getElementById("year").textContent = new Date().getFullYear();
renderCatalog();
