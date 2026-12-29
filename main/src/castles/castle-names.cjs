'use strict';
// Castle names as the game shows them, by league and official index: the API does not send them. Same in both languages.
// Each league has its own map and names; a castle without one shows as "Castle 63".
const NAMES = {
  // prettier-ignore
  'Conquerors of Wraeclast': [
    'Hinekora Hold', 'Garukhan Manor', 'Solerai Manor', 'Skothe Stronghold', 'Shakari Refuge', // 0
    'Greatwolf Hold', 'Khatal Bastion', 'Khatal Keep', 'Weylin Bastion', 'Tawhoa Keep', // 5
    'Hinekora Manor', 'Skothe Palace', 'Khatal Palace', 'Valako Stronghold', 'Greatwolf Refuge', // 10
    'Shakari Bastion', 'Varashta Acropolis', 'Tukohama Acropolis', 'Valako Manor', 'Craiceann Acropolis', // 15
    'Varashta Manor', 'Rongokurai Keep', 'Greatwolf Keep', 'Ngamahu Palace', 'Skothe Bastion', // 20
    'Gull Acropolis', 'Weylin Stronghold', 'Rashi Bastion', 'Rigwald Palace', 'Tasalio Manor', // 25
    'Asenath Bastion', 'Halani Refuge', 'Valako Keep', 'Varashta Rampart', 'Garukhan Hold', // 30
    'Greatwolf Stronghold', 'Lundara Keep', 'Ngamahu Stronghold', 'Rashi Hold', 'Rashi Manor', // 35
    'Halani Stronghold', 'Skothe Garrison', 'Solerai Keep', 'Weylin Acropolis', 'Lani Hua Stronghold', // 40
    'Halani Bastion', 'Kitava Stronghold', 'Varashta Hold', 'Craiceann Refuge', 'Rigwald Fortress', // 45
    'Gull Hold', 'Gull Fortress', 'Fenumus Palace', 'Greatwolf Palace', 'Tawhoa Manor', // 50
    'Shakari Acropolis', 'Rigwald Bastion', 'Lundara Rampart', 'Halani Palace', 'Varashta Keep', // 55
    'Shakari Redoubt', 'Kitava Hold', 'Asenath Keep', 'Craiceann Hold', 'Garukhan Garrison', // 60
    'Ngamahu Hold', 'Greatwolf Acropolis', 'Solerai Refuge', 'Greatwolf Fortress', 'Sione Manor', // 65
    'Kitava Redoubt', 'Lundara Refuge', 'Rongokurai Manor', 'Gull Keep', 'Lundara Redoubt', // 70
    'Garukhan Keep', 'Ramako Fortress', 'Ngamahu Manor', 'Craiceann Keep', 'Hrimnor Rampart', // 75
    'Weylin Refuge', 'Skothe Keep', 'Asenath Hold', 'Hinekora Redoubt', 'Hrimnor Garrison', // 80
    'Lani Hua Acropolis', 'Hrimnor Keep', 'Tawhoa Redoubt', 'Tukohama Palace', 'Fenumus Refuge', // 85
    'Solerai Redoubt', 'Craiceann Palace', 'Craiceann Stronghold', 'Greatwolf Garrison', 'Lani Hua Palace', // 90
    'Varashta Bastion', 'Tasalio Palace', 'Khatal Redoubt', 'Skothe Fortress', 'Asenath Acropolis', // 95
  ],
  // prettier-ignore
  'HC Conquerors of Wraeclast': {
    1: 'Lundara Hold', 3: 'Farrul Refuge', 4: 'Ramako Hold', 5: 'Rashi Bastion', 6: 'Khatal Rampart',
    10: 'Sione Palace', 11: 'Lundara Stronghold', 12: 'Asenath Garrison', 15: 'Asenath Chateau', 16: 'Rashi Palace',
    17: 'Varashta Hold', 19: 'Valako Rampart', 22: 'Solerai Refuge', 23: 'Weylin Stronghold', 24: 'Lundara Garrison',
    26: 'Tasalio Chateau', 27: 'Tasalio Acropolis', 28: 'Lani Hua Hold', 30: 'Shakari Redoubt', 32: 'Skothe Stronghold',
    34: 'Greatwolf Garrison', 35: 'Solerai Rampart', 36: 'Greatwolf Manor', 38: 'Craiceann Manor', 40: 'Hrimnor Refuge',
    46: 'Garukhan Palace', 47: 'Weylin Garrison', 49: 'Garukhan Rampart', 52: 'Hrimnor Chateau', 53: 'Gull Keep',
    56: 'Lani Hua Rampart', 57: 'Gull Palace', 59: 'Rigwald Refuge', 62: 'Saqawal Chateau', 63: 'Asenath Fortress',
    65: 'Arohongui Rampart', 67: 'Skothe Rampart', 70: 'Lani Hua Acropolis', 73: 'Hinekora Palace', 82: 'Valako Redoubt',
    83: 'Tawhoa Rampart', 84: 'Rongokurai Chateau', 88: 'Ramako Chateau', 89: 'Greatwolf Palace', 91: 'Weylin Keep',
    94: 'Rashi Chateau',
  },
};

const castleName = (league, index) => (Object.hasOwn(NAMES, league) ? (NAMES[league][index] ?? '') : '');

module.exports = { NAMES, castleName };
