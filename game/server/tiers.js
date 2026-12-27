// The rarity ladder. One point is ten metres of depth.
var TIERS = {
  common:   { points: 10,  label: "נפוץ" },
  trap:     { points: 15,  label: "מלכודת" },
  familiar: { points: 30,  label: "מוכר" },
  rare:     { points: 60,  label: "נדיר" },
  veryRare: { points: 85,  label: "נדיר מאוד" },
  million:  { points: 100, label: "אחד במיליון" }
};
var METERS_PER_POINT = 10;

module.exports = { TIERS: TIERS, METERS_PER_POINT: METERS_PER_POINT };
