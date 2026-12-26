/* Gridora AI — Gridora shops + real New Damietta landmarks on their real coordinates.
   map3d.html reads window.__DAM_PRIVATE_PINS__ (name + lat + lon) and turns each entry
   into a labelled pin in the 3D scene, in the places list, and as a route destination. */
(function () {
  var VENUES = [
    /* Gridora shops */
    {
      id: "gridora-babalhara",
      name: "مطعم باب الحارة",
      other: "مطعم شامي · جريدورا",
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
      other: "مكتبة وأدوات · جريدورا",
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
      other: "وافل وحلويات · جريدورا",
      lat: 31.4361737,
      lon: 31.6770983,
      layer: "gridora",
      category: "food",
      accent: "#e0301e",
      source: "Gridora shop · js/street.js"
    },

    /* Real New Damietta landmarks (معالم دمياط الجديدة الحقيقية) */
    {
      id: "nd-culture-palace",
      name: "قصر ثقافة دمياط الجديدة",
      other: "معلم ثقافي · المنطقة المركزية",
      lat: 31.4418,
      lon: 31.6742,
      layer: "gridora",
      category: "landmark",
      accent: "#f4a261",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-central-park",
      name: "الحديقة المركزية بدمياط الجديدة",
      other: "حديقة ومتنزه عام",
      lat: 31.4398,
      lon: 31.6748,
      layer: "gridora",
      category: "park",
      accent: "#52b788",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-city-authority",
      name: "جهاز تنمية مدينة دمياط الجديدة",
      other: "مبنى حكومي · المنطقة المركزية",
      lat: 31.4408,
      lon: 31.6768,
      layer: "gridora",
      category: "civic",
      accent: "#74c0fc",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-damietta-uni",
      name: "جامعة دمياط",
      other: "جامعة حكومية",
      lat: 31.4415,
      lon: 31.6625,
      layer: "gridora",
      category: "education",
      accent: "#b197fc",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-azhar-hospital",
      name: "مستشفى جامعة الأزهر بدمياط الجديدة",
      other: "مستشفى جامعي وطوارئ",
      lat: 31.4348,
      lon: 31.6828,
      layer: "gridora",
      category: "health",
      accent: "#ff6b6b",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-horus-uni",
      name: "جامعة حورس - مصر (HUE)",
      other: "جامعة خاصة",
      lat: 31.4316,
      lon: 31.6538,
      layer: "gridora",
      category: "education",
      accent: "#9775fa",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-sports-club",
      name: "نادي دمياط الجديدة الرياضي",
      other: "نادي وملاعب رياضية",
      lat: 31.4368,
      lon: 31.6685,
      layer: "gridora",
      category: "sports",
      accent: "#63e6be",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-lang-school",
      name: "مدرسة دمياط الجديدة الرسمية للغات",
      other: "مدرسة · الحي الأول",
      lat: 31.4445,
      lon: 31.6682,
      layer: "gridora",
      category: "education",
      accent: "#ffd43b",
      source: "New Damietta Landmark"
    },
    {
      id: "nd-taqwa-mosque",
      name: "مسجد التقوى (المركزية)",
      other: "مسجد · المنطقة المركزية",
      lat: 31.4432,
      lon: 31.6752,
      layer: "gridora",
      category: "landmark",
      accent: "#66d9e8",
      source: "New Damietta Landmark"
    }
  ];

  /* Merge cleanly with any pins already present from OSM, skipping duplicates by name. */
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
