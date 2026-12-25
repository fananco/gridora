/* Gridora AI — the street game's venues, on their real coordinates, inside the 3D map.
   map3d.html reads window.__DAM_PRIVATE_PINS__ (name + lat + lon) and turns each entry
   into a labelled pin in the scene, in the places list and as a walk-to destination.
   Coordinates are the ones js/street.js already carries for each shop (they come from
   the shops' own listed positions, not eyeballed); the accent is the venue's own colour
   in the street game. Shops without a real coordinate are deliberately left out. */
(function () {
  var VENUES = [
    {
      id: "gridora-babalhara",
      name: "مطعم باب الحارة",
      other: "مطعم",
      lat: 31.4456998,
      lon: 31.671566,
      layer: "gridora",
      category: "food",
      accent: "#e2705a",
      source: "Gridora shop · js/street.js"
    },
    {
      id: "gridora-bernasos",
      name: "برناسوس",
      other: "مكتبة وأدوات",
      lat: 31.4409458,
      lon: 31.6818506,
      layer: "gridora",
      category: "shopping",
      accent: "#8fd98f",
      source: "Gridora shop · js/street.js"
    },
    {
      id: "gridora-ova",
      name: "أوڤا OVA",
      other: "وافل وحلويات",
      lat: 31.4361737,
      lon: 31.6770983,
      layer: "gridora",
      category: "food",
      accent: "#e0301e",
      source: "Gridora shop · js/street.js"
    }
  ];
  /* The page may already have an (empty) pin list, and its own dataset already
     carries three of these venues from OSM, so merge instead of replacing and
     skip anything already there by name. */
  var list = Array.isArray(window.__DAM_PRIVATE_PINS__) ? window.__DAM_PRIVATE_PINS__ : [];
  var have = {};
  for (var i = 0; i < list.length; i++) if (list[i] && list[i].name) have[list[i].name] = 1;
  for (var j = 0; j < VENUES.length; j++) {
    var v = VENUES[j];
    if (have[v.name]) continue;
    list.push(v);
  }
  window.__DAM_PRIVATE_PINS__ = list;
})();
