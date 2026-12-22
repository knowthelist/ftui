/*
  19 intermediates:
  CLOUDLESS, SUNNY, FAIR, PARTLY_CLOUDY, MOSTLY_CLOUDY, CLOUDY, VERY_CLOUDY, OVERCAST,
  FOGGY, DRIZZLE, LIGHT_SHOWERS, SHOWERS, RAIN_SNOW, SNOW_SHOWER, THUNDERSTORM, SNOW,
  SCATTERED_THUNDERSTORM, NA, CLEAR
*/

export const dwdCloudIconConditions = {
  0: 'CLOUDLESS',
  15: 'FAIR',
  40: 'PARTLY_CLOUDY',
  75: 'CLOUDY',
  90: 'OVERCAST',
};

function mapDwdCloudIconCondition(value) {
  const cloudCover = String(value == null ? '' : value).trim();
  if (!cloudCover || !Number.isFinite(Number(cloudCover))) {
    return 'NA';
  }

  const thresholds = Object.keys(dwdCloudIconConditions)
    .map(Number)
    .filter(threshold => threshold <= Number(cloudCover))
    .sort((a, b) => a - b);
  const threshold = thresholds[thresholds.length - 1];
  return threshold === undefined ? 'NA' : dwdCloudIconConditions[threshold];
}

export const dwdCloudDescriptions = {
  0: 'Klar',
  15: 'Heiter',
  40: 'Teils bewölkt',
  75: 'Bewölkt',
  90: 'Bedeckt',
};

export const dwdWeatherDescriptions = {
  0: 'Klar',
  1: 'Klar',
  2: 'Teils bewölkt',
  3: 'Stark bewölkt',
  4: 'Rauch',
  5: 'Dunst',
  '[6-9]': 'Staub oder Sand',
  10: 'Dunst',
  '1[12]': 'Nebel',
  13: 'Wetterleuchten',
  '1[456]': 'Niederschlag in Nähe',
  17: 'Gewitter in Nähe',
  18: 'Windböen',
  19: 'Trombe',
  20: 'Nach Nieselregen',
  21: 'Nach Regen',
  22: 'Nach Schnee',
  23: 'Nach Schnee/Eis',
  24: 'Nach Eisregen',
  25: 'Nach Regenschauern',
  26: 'Nach Schneeschauern',
  27: 'Nach Graupel/Hagel',
  28: 'Nach Nebel',
  29: 'Nach Gewitter',
  '3[0-5]': 'Sandsturm',
  '3[6-9]': 'Schneetreiben',
  '4[0-9]': 'Nebel',
  '5[0-5]': 'Nieselregen',
  '5[67]': 'Gefrierender Nieselregen',
  '5[89]': 'Nieselregen',
  '6[0-5]': 'Regen',
  '6[67]': 'Eisregen',
  '6[89]': 'Schneeregen',
  '7[0-8]': 'Schnee',
  79: 'Eiskörner',
  '8[0-2]': 'Regenschauer',
  '8[34]': 'Schneeregen',
  '8[56]': 'Schneeschauer',
  '8[78]': 'Graupel',
  89: 'Hagel',
  '9[01]': 'Regen nach Gewitter',
  '9[23]': 'Schauer nach Gewitter',
  '9[4-9]': 'Gewitter',
  '.*': 'Wetter unbekannt',
};

/**
 * Converts a six-digit Netatmo weather symbol into one of FTUI's
 * 19 intermediate weather conditions.
 *
 * Digit layout:
 * 1: celestial body (1 = sun, 2 = moon, 3 = neutral)
 * 2: cloud intensity
 * 3: rain intensity
 * 4: snow intensity
 * 5: hail intensity
 * 6: special condition
 */
export function decodeNetatmoSymbol(value) {
  const code = String(value == null ? '' : value).trim();

  if (!/^\d{6}$/.test(code)) {
    return 'NA';
  }

  const [
    celestial,
    clouds,
    rain,
    snow,
    hail,
    special,
  ] = [...code].map(Number);

  // Lightning has the highest priority.
  if (special === 1) {
    return 'THUNDERSTORM';
  }

  if (special === 3) {
    return 'FOGGY';
  }

  // Warning and flood have no matching FTUI condition.
  if (special === 2 || special === 5) {
    return 'NA';
  }

  // Mixed rain and snow.
  if (rain > 0 && snow > 0) {
    return 'RAIN_SNOW';
  }

  // Snow and hail.
  if (snow > 0 || hail > 0) {
    return snow === 1 && hail === 0
      ? 'SNOW_SHOWER'
      : 'SNOW';
  }

  // Rain intensity.
  if (rain === 1) {
    return 'LIGHT_SHOWERS';
  }

  if (rain >= 2) {
    return 'SHOWERS';
  }

  // Wind has no dedicated FTUI intermediate condition.
  if (special === 4) {
    return 'CLOUDY';
  }

  // Dry weather: map cloud intensity.
  switch (clouds) {
    case 0:
      return celestial === 3 ? 'CLEAR' : 'CLOUDLESS';

    case 1:
      return celestial === 3 ? 'CLOUDY' : 'FAIR';

    case 2:
      return celestial === 3 ? 'CLOUDY' : 'PARTLY_CLOUDY';

    case 3:
      return celestial === 3 ? 'OVERCAST' : 'MOSTLY_CLOUDY';

    default:
      return 'NA';
  }
}

export const providerSet = {
  netatmo: decodeNetatmoSymbol,
  'dwd-cloud': mapDwdCloudIconCondition,
  proplanta: {
    wolkenlos: 'CLOUDLESS',
    sonnig: 'SUNNY',
    heiter: 'FAIR',
    'leicht bewölkt': 'PARTLY_CLOUDY',
    wolkig: 'MOSTLY_CLOUDY',
    'bewölkt': 'CLOUDY',
    'stark bewölkt': 'VERY_CLOUDY',
    bedeckt: 'OVERCAST',
    Nebel: 'FOGGY',
    'Sprühregen': 'DRIZZLE',
    Regenschauer: 'LIGHT_SHOWERS',
    Regen: 'SHOWERS',
    Schneeregen: 'RAIN_SNOW',
    Schneeschauer: 'SNOW_SHOWER',
    Gewitter: 'THUNDERSTORM',
    Schneefall: 'SNOW',
    'unterschiedlich bewölkt, vereinzelt Schauer und Gewitter': 'SCATTERED_THUNDERSTORM',
    nb: 'NA',
    klar: 'CLEAR',
  },
  proplantaICON: {
    /* Day Icons */
    t1: 'CLOUDLESS',
    t2: 'PARTLY_CLOUDY',
    t3: 'MOSTLY_CLOUDY',
    t4: 'CLOUDY',
    t5: 'OVERCAST',
    t6: 'LIGHT_SHOWERS',
    t7: 'SHOWERS',
    t8: 'SCATTERED_THUNDERSTORM',
    t9: 'SNOW_SHOWER',
    t10: 'SNOW',
    t11: 'RAIN_SNOW',
    t12: 'HAZE',
    t13: 'FOGGY',
    t14: 'DRIZZLE',
    /* Night Icons */
    n1: 'CLOUDLESS_NIGHT',
    n2: 'PARTLY_CLOUDY_NIGHT',
    n3: 'MOSTLY_CLOUDY_NIGHT',
    n4: 'CLOUDY_NIGHT',
    n5: 'OVERCAST_NIGHT',
    n6: 'LIGHT_SHOWERS_NIGHT',
    n7: 'SHOWERS_NIGHT',
    n8: 'SCATTERED_THUNDERSTORM_NIGHT',
    n9: 'SNOW_SHOWER_NIGHT',
    n10: 'SNOW_NIGHT',
    n11: 'RAIN_SNOW_NIGHT',
    n12: 'HAZE_NIGHT',
    n13: 'FOGGY_NIGHT',
    n14: 'DRIZZLE_NIGHT',
    na: 'NA',
  },
  proplantaICON_LONG: {
    /* Day Icons */
    'https://www.proplanta.de/wetterdaten/images/symbole/t1.gif': 'CLOUDLESS',
    'https://www.proplanta.de/wetterdaten/images/symbole/t2.gif': 'PARTLY_CLOUDY',
    'https://www.proplanta.de/wetterdaten/images/symbole/t3.gif': 'MOSTLY_CLOUDY',
    'https://www.proplanta.de/wetterdaten/images/symbole/t4.gif': 'CLOUDY',
    'https://www.proplanta.de/wetterdaten/images/symbole/t5.gif': 'OVERCAST',
    'https://www.proplanta.de/wetterdaten/images/symbole/t6.gif': 'LIGHT_SHOWERS',
    'https://www.proplanta.de/wetterdaten/images/symbole/t7.gif': 'SHOWERS',
    'https://www.proplanta.de/wetterdaten/images/symbole/t8.gif': 'SCATTERED_THUNDERSTORM',
    'https://www.proplanta.de/wetterdaten/images/symbole/t9.gif': 'SNOW_SHOWER',
    'https://www.proplanta.de/wetterdaten/images/symbole/t10.gif': 'SNOW',
    'https://www.proplanta.de/wetterdaten/images/symbole/t11.gif': 'RAIN_SNOW',
    'https://www.proplanta.de/wetterdaten/images/symbole/t12.gif': 'HAZE',
    'https://www.proplanta.de/wetterdaten/images/symbole/t13.gif': 'FOGGY',
    'https://www.proplanta.de/wetterdaten/images/symbole/t14.gif': 'DRIZZLE',
    /* Night Icons */
    'https://www.proplanta.de/wetterdaten/images/symbole/n1.gif': 'CLOUDLESS_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n2.gif': 'PARTLY_CLOUDY_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n3.gif': 'MOSTLY_CLOUDY_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n4.gif': 'CLOUDY_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n5.gif': 'OVERCAST_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n6.gif': 'LIGHT_SHOWERS_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n7.gif': 'SHOWERS_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n8.gif': 'SCATTERED_THUNDERSTORM_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n9.gif': 'SNOW_SHOWER_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n10.gif': 'SNOW_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n11.gif': 'RAIN_SNOW_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n12.gif': 'HAZE_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n13.gif': 'FOGGY_NIGHT',
    'https://www.proplanta.de/wetterdaten/images/symbole/n14.gif': 'DRIZZLE_NIGHT',
    na: 'NA',
  },
  dwd:  {
    "0": "CLEAR",
    "1": "CLEAR",
    "2": "PARTLY_CLOUDY",
    "3": "MOSTLY_CLOUDY",
    "4": "CLOUDLESS",
    "5": "SUNNY",
    "6": "FAIR",
    "7": "PARTLY_CLOUDY",
    "8": "MOSTLY_CLOUDY",
    "9": "CLOUDY",
    "10": "VERY_CLOUDY",
    "11": "OVERCAST",
    "12": "OVERCAST",
    "13": "OVERCAST",
    "14": "OVERCAST",
    "15": "OVERCAST",
    "16": "OVERCAST",
    "17": "OVERCAST",
    "18": "OVERCAST",
    "19": "OVERCAST",
    "20": "OVERCAST",
    "21": "OVERCAST",
    "22": "OVERCAST",
    "23": "OVERCAST",
    "24": "OVERCAST",
    "25": "OVERCAST",
    "26": "OVERCAST",
    "27": "OVERCAST",
    "28": "OVERCAST",
    "29": "OVERCAST",
    "30": "OVERCAST",
    "31": "OVERCAST",
    "32": "OVERCAST",
    "33": "OVERCAST",
    "34": "OVERCAST",
    "35": "OVERCAST",
    "36": "OVERCAST",
    "37": "OVERCAST",
    "38": "OVERCAST",
    "39": "OVERCAST",
    "40": "OVERCAST",
    "41": "OVERCAST",
    "42": "OVERCAST",
    "43": "OVERCAST",
    "44": "OVERCAST",
    "45": "FOGGY",
    "46": "FOGGY",
    "47": "FOGGY",
    "48": "FOGGY",
    "49": "FOGGY",
    "50": "FOGGY",
    "51": "DRIZZLE",
    "52": "DRIZZLE",
    "53": "DRIZZLE",
    "54": "DRIZZLE",
    "55": "DRIZZLE",
    "56": "DRIZZLE",
    "57": "DRIZZLE",
    "58": "DRIZZLE",
    "59": "DRIZZLE",
    "60": "DRIZZLE",
    "61": "LIGHT_SHOWERS",
    "62": "LIGHT_SHOWERS",
    "63": "SHOWERS",
    "64": "SHOWERS",
    "65": "SHOWERS",
    "66": "RAIN_SNOW",
    "67": "RAIN_SNOW",
    "68": "SNOW_SHOWER",
    "69": "SNOW_SHOWER",
    "70": "SNOW_SHOWER",
    "71": "SNOW_SHOWER",
    "72": "SNOW_SHOWER",
    "73": "SNOW_SHOWER",
    "74": "SNOW_SHOWER",
    "75": "SNOW_SHOWER",
    "76": "SNOW_SHOWER",
    "77": "SNOW_SHOWER",
    "78": "SNOW_SHOWER",
    "79": "SNOW_SHOWER",
    "80": "LIGHT_SHOWERS",
    "81": "SHOWERS",
    "82": "SHOWERS",
    "83": "SNOW_SHOWER",
    "84": "SNOW_SHOWER",
    "85": "SNOW_SHOWER",
    "86": "THUNDERSTORM",
    "87": "THUNDERSTORM",
    "89": "SCATTERED_THUNDERSTORM",
    "90": "SCATTERED_THUNDERSTORM",
    "91": "SCATTERED_THUNDERSTORM",
    "92": "SCATTERED_THUNDERSTORM",
    "93": "SCATTERED_THUNDERSTORM",
    "94": "SCATTERED_THUNDERSTORM",
    "95": "THUNDERSTORM",
    "96": "THUNDERSTORM",
    "97": "THUNDERSTORM",
    "98": "SCATTERED_THUNDERSTORM",
    "99": "THUNDERSTORM"
  },
}

export const iconSet = {
  kleinklima: {
    CLOUDLESS: './icons/weather/kleinklima/sunny.svg',
    SUNNY: './icons/weather/kleinklima/sunny.svg',
    FAIR: './icons/weather/kleinklima/mostly_sunny.svg',
    PARTLY_CLOUDY: './icons/weather/kleinklima/mostly_cloudy.svg',
    MOSTLY_CLOUDY: './icons/weather/kleinklima/mostly_cloudy.svg',
    CLOUDY: './icons/weather/kleinklima/mostly_cloudy.svg',
    VERY_CLOUDY: './icons/weather/kleinklima/mostly_cloudy.svg',
    OVERCAST: './icons/weather/kleinklima/overcast.svg',
    FOGGY: './icons/weather/kleinklima/haze.svg',
    DRIZZLE: './icons/weather/kleinklima/mist.svg',
    LIGHT_SHOWERS: './icons/weather/kleinklima/showers.svg',
    SHOWERS: './icons/weather/kleinklima/rain.svg',
    RAIN_SNOW: './icons/weather/kleinklima/rainsnow.svg',
    SNOW_SHOWER: './icons/weather/kleinklima/chance_of_snow.svg',
    THUNDERSTORM: './icons/weather/kleinklima/thunderstorm.svg',
    SNOW: './icons/weather/kleinklima/heavysnow.svg',
    SCATTERED_THUNDERSTORM: './icons/weather/kleinklima/scatteredthunderstorms.svg',
    NA: './icons/weather/kleinklima/na.svg',
    CLEAR: './icons/weather/kleinklima/clear.png',
  },
  kleinklimaFHEM: {
    CLOUDLESS: '../images/default/weather/sunny.png',
    SUNNY: '../images/default/weather/sunny.png',
    FAIR: '../images/default/weather/mostly_sunny.png',
    PARTLY_CLOUDY: '../images/default/weather/partly_cloudy.png',
    MOSTLY_CLOUDY: '../images/default/weather/mostly_cloudy.png',
    CLOUDY: '../images/default/weather/mostly_cloudy.png',
    VERY_CLOUDY: '../images/default/weather/cloudy.png',
    OVERCAST: '../images/default/weather/overcast.png',
    FOGGY: '../images/default/weather/fog.png',
    DRIZZLE: '../images/default/weather/drizzle.png',
    LIGHT_SHOWERS: '../images/default/weather/chance_of_rain.png',
    SHOWERS: '../images/default/weather/rain.png',
    RAIN_SNOW: '../images/default/weather/rainsnow.png',
    SNOW_SHOWER: '../images/default/weather/chance_of_snow.png',
    THUNDERSTORM: '../images/default/weather/thunderstorm.png',
    SNOW: '../images/default/weather/heavysnow.png',
    SCATTERED_THUNDERSTORM: '../images/default/weather/scatteredthunderstorms.png',
    CLOUDLESS_NIGHT: '../images/default/weather/clear.png',
    FAIR_NIGHT: '../images/default/weather/mostly_clear_night.png',
    PARTLY_CLOUDY_NIGHT: '../images/default/weather/partly_cloudy_night.png',
    MOSTLY_CLOUDY_NIGHT: '../images/default/weather/mostly_cloudy_night.png',
    CLOUDY_NIGHT: '../images/default/weather/mostly_cloudy_night.png',
    VERY_CLOUDY_NIGHT: '../images/default/weather/cloudy.png',
    OVERCAST_NIGHT: '../images/default/weather/overcast.png',
    FOGGY_NIGHT: '../images/default/weather/fog_night.png',
    DRIZZLE_NIGHT: '../images/default/weather/drizzle_night.png',
    LIGHT_SHOWERS_NIGHT: '../images/default/weather/chance_of_rain_night.png',
    SHOWERS_NIGHT: '../images/default/weather/rain.png',
    RAIN_SNOW_NIGHT: '../images/default/weather/rainsnow.png',
    SNOW_SHOWER_NIGHT: '../images/default/weather/chance_of_storm_night.png',
    THUNDERSTORM_NIGHT: '../images/default/weather/thunderstorm.png',
    SNOW_NIGHT: '../images/default/weather/heavysnow.png',
    SCATTERED_THUNDERSTORM_NIGHT: '../images/default/weather/scatteredthunderstorms_night.png',
    NA: '../images/default/weather/na.png',
    CLEAR: '../images/default/weather/clear.png',
    HAZE: '../images/default/weather/haze.png',
    HAZE_NIGHT: '../images/default/weather/haze_night.png',
  },
  bas: { /* obsolate - will be replaced by basfill in future versions */
    CLOUDLESS:'./icons/weather/bas/bas_clear-day.svg',
    SUNNY:'./icons/weather/bas/bas_clear-day.svg',
    FAIR:'./icons/weather/bas/bas_partly-cloudy-day.svg',
    PARTLY_CLOUDY:'./icons/weather/bas/bas_partly-cloudy-day.svg',
    MOSTLY_CLOUDY:'./icons/weather/bas/bas_overcast-day.svg',
    CLOUDY:'./icons/weather/bas/bas_cloudy.svg',
    VERY_CLOUDY:'./icons/weather/bas/bas_cloudy.svg',
    OVERCAST:'./icons/weather/bas/bas_overcast-day.svg',
    LIGHT_SHOWERS:'./icons/weather/bas/bas_partly-cloudy-day-rain.svg',
    SHOWERS:'./icons/weather/bas/bas_rain.svg',
    THUNDERSTORM:'./icons/weather/bas/bas_thunderstorms-day.svg',
    SCATTERED_THUNDERSTORM:'./icons/weather/bas/bas_thunderstorms-day-rain.svg',
    SNOW_SHOWER:'./icons/weather/bas/bas_partly-cloudy-day-snow.svg',
    SNOW:'./icons/weather/bas/bas_snow.svg',
    RAIN_SNOW:'./icons/weather/bas/bas_partly-cloudy-day-sleet.svg',
    HAZE:'./icons/weather/bas/bas_partly-cloudy-day-fog.svg',
    FOGGY:'./icons/weather/bas/bas_fog-day.svg',
    DRIZZLE:'./icons/weather/bas/bas_drizzle.svg',
    CLOUDLESS_NIGHT:'./icons/weather/bas/bas_clear-night.svg',
    FAIR_NIGHT:'./icons/weather/bas/bas_partly-cloudy-night.svg',
    PARTLY_CLOUDY_NIGHT:'./icons/weather/bas/bas_partly-cloudy-night.svg',
    MOSTLY_CLOUDY_NIGHT:'./icons/weather/bas/bas_overcast-night.svg',
    CLOUDY_NIGHT:'./icons/weather/bas/bas_cloudy.svg',
    VERY_CLOUDY_NIGHT:'./icons/weather/bas/bas_cloudy.svg',
    OVERCAST_NIGHT:'./icons/weather/bas/bas_overcast-night.svg',
    LIGHT_SHOWERS_NIGHT:'./icons/weather/bas/bas_partly-cloudy-night-rain.svg',
    SHOWERS_NIGHT:'./icons/weather/bas/bas_rain.svg',
    THUNDERSTORM_NIGHT:'./icons/weather/bas/bas_thunderstorms-night.svg',
    SCATTERED_THUNDERSTORM_NIGHT:'./icons/weather/bas/bas_thunderstorms-night-rain.svg',
    SNOW_SHOWER_NIGHT:'./icons/weather/bas/bas_partly-cloudy-night-snow.svg',
    SNOW_NIGHT:'./icons/weather/bas/bas_snow.svg',
    RAIN_SNOW_NIGHT:'./icons/weather/bas/bas_partly-cloudy-night-sleet.svg',
    HAZE_NIGHT:'./icons/weather/bas/bas_partly-cloudy-night-fog.svg',
    FOGGY_NIGHT:'./icons/weather/bas/bas_fog-night.svg',
    DRIZZLE_NIGHT:'./icons/weather/bas/bas_drizzle.svg',
    CLEAR: './icons/weather/bas/bas_clear-night.svg',
    NA:'./icons/none.svg',
  },
  basfill: {
    CLOUDLESS:'./icons/weather/bas/fill/all/clear-day.svg',
    SUNNY:'./icons/weather/bas/fill/all/clear-day.svg',
    FAIR:'./icons/weather/bas/fill/all/partly-cloudy-day.svg',
    PARTLY_CLOUDY:'./icons/weather/bas/fill/all/partly-cloudy-day.svg',
    MOSTLY_CLOUDY:'./icons/weather/bas/fill/all/overcast-day.svg',
    CLOUDY:'./icons/weather/bas/fill/all/cloudy.svg',
    VERY_CLOUDY:'./icons/weather/bas/fill/all/cloudy.svg',
    OVERCAST:'./icons/weather/bas/fill/all/overcast-day.svg',
    LIGHT_SHOWERS:'./icons/weather/bas/fill/all/partly-cloudy-day-rain.svg',
    SHOWERS:'./icons/weather/bas/fill/all/rain.svg',
    THUNDERSTORM:'./icons/weather/bas/fill/all/thunderstorms-day.svg',
    SCATTERED_THUNDERSTORM:'./icons/weather/bas/fill/all/thunderstorms-day-rain.svg',
    SNOW_SHOWER:'./icons/weather/bas/fill/all/partly-cloudy-day-snow.svg',
    SNOW:'./icons/weather/bas/fill/all/snow.svg',
    RAIN_SNOW:'./icons/weather/bas/fill/all/partly-cloudy-day-sleet.svg',
    HAZE:'./icons/weather/bas/fill/all/partly-cloudy-day-fog.svg',
    FOGGY:'./icons/weather/bas/fill/all/fog-day.svg',
    DRIZZLE:'./icons/weather/bas/fill/all/drizzle.svg',
    CLOUDLESS_NIGHT:'./icons/weather/bas/fill/all/clear-night.svg',
    FAIR_NIGHT:'./icons/weather/bas/fill/all/partly-cloudy-night.svg',
    PARTLY_CLOUDY_NIGHT:'./icons/weather/bas/fill/all/partly-cloudy-night.svg',
    MOSTLY_CLOUDY_NIGHT:'./icons/weather/bas/fill/all/overcast-night.svg',
    CLOUDY_NIGHT:'./icons/weather/bas/fill/all/cloudy.svg',
    VERY_CLOUDY_NIGHT:'./icons/weather/bas/fill/all/cloudy.svg',
    OVERCAST_NIGHT:'./icons/weather/bas/fill/all/overcast-night.svg',
    LIGHT_SHOWERS_NIGHT:'./icons/weather/bas/fill/all/partly-cloudy-night-rain.svg',
    SHOWERS_NIGHT:'./icons/weather/bas/fill/all/rain.svg',
    THUNDERSTORM_NIGHT:'./icons/weather/bas/fill/all/thunderstorms-night.svg',
    SCATTERED_THUNDERSTORM_NIGHT:'./icons/weather/bas/fill/all/thunderstorms-night-rain.svg',
    SNOW_SHOWER_NIGHT:'./icons/weather/bas/fill/all/partly-cloudy-night-snow.svg',
    SNOW_NIGHT:'./icons/weather/bas/fill/all/snow.svg',
    RAIN_SNOW_NIGHT:'./icons/weather/bas/fill/all/partly-cloudy-night-sleet.svg',
    HAZE_NIGHT:'./icons/weather/bas/fill/all/partly-cloudy-night-fog.svg',
    FOGGY_NIGHT:'./icons/weather/bas/fill/all/fog-night.svg',
    DRIZZLE_NIGHT:'./icons/weather/bas/fill/all/drizzle.svg',
    CLEAR: './icons/weather/bas/fill/all/clear-night.svg',
    NA:'./icons/none.svg',
  },
  basline: {
    CLOUDLESS:'./icons/weather/bas/line/all/clear-day.svg',
    SUNNY:'./icons/weather/bas/line/all/clear-day.svg',
    FAIR:'./icons/weather/bas/line/all/partly-cloudy-day.svg',
    PARTLY_CLOUDY:'./icons/weather/bas/line/all/partly-cloudy-day.svg',
    MOSTLY_CLOUDY:'./icons/weather/bas/line/all/overcast-day.svg',
    CLOUDY:'./icons/weather/bas/line/all/cloudy.svg',
    VERY_CLOUDY:'./icons/weather/bas/line/all/cloudy.svg',
    OVERCAST:'./icons/weather/bas/line/all/overcast-day.svg',
    LIGHT_SHOWERS:'./icons/weather/bas/line/all/partly-cloudy-day-rain.svg',
    SHOWERS:'./icons/weather/bas/line/all/rain.svg',
    THUNDERSTORM:'./icons/weather/bas/line/all/thunderstorms-day.svg',
    SCATTERED_THUNDERSTORM:'./icons/weather/bas/line/all/thunderstorms-day-rain.svg',
    SNOW_SHOWER:'./icons/weather/bas/line/all/partly-cloudy-day-snow.svg',
    SNOW:'./icons/weather/bas/line/all/snow.svg',
    RAIN_SNOW:'./icons/weather/bas/line/all/partly-cloudy-day-sleet.svg',
    HAZE:'./icons/weather/bas/line/all/partly-cloudy-day-fog.svg',
    FOGGY:'./icons/weather/bas/line/all/fog-day.svg',
    DRIZZLE:'./icons/weather/bas/line/all/drizzle.svg',
    CLOUDLESS_NIGHT:'./icons/weather/bas/line/all/clear-night.svg',
    FAIR_NIGHT:'./icons/weather/bas/line/all/partly-cloudy-night.svg',
    PARTLY_CLOUDY_NIGHT:'./icons/weather/bas/line/all/partly-cloudy-night.svg',
    MOSTLY_CLOUDY_NIGHT:'./icons/weather/bas/line/all/overcast-night.svg',
    CLOUDY_NIGHT:'./icons/weather/bas/line/all/cloudy.svg',
    VERY_CLOUDY_NIGHT:'./icons/weather/bas/line/all/cloudy.svg',
    OVERCAST_NIGHT:'./icons/weather/bas/line/all/overcast-night.svg',
    LIGHT_SHOWERS_NIGHT:'./icons/weather/bas/line/all/partly-cloudy-night-rain.svg',
    SHOWERS_NIGHT:'./icons/weather/bas/line/all/rain.svg',
    THUNDERSTORM_NIGHT:'./icons/weather/bas/line/all/thunderstorms-night.svg',
    SCATTERED_THUNDERSTORM_NIGHT:'./icons/weather/bas/line/all/thunderstorms-night-rain.svg',
    SNOW_SHOWER_NIGHT:'./icons/weather/bas/line/all/partly-cloudy-night-snow.svg',
    SNOW_NIGHT:'./icons/weather/bas/line/all/snow.svg',
    RAIN_SNOW_NIGHT:'./icons/weather/bas/line/all/partly-cloudy-night-sleet.svg',
    HAZE_NIGHT:'./icons/weather/bas/line/all/partly-cloudy-night-fog.svg',
    FOGGY_NIGHT:'./icons/weather/bas/line/all/fog-night.svg',
    DRIZZLE_NIGHT:'./icons/weather/bas/line/all/drizzle.svg',
    CLEAR: './icons/weather/bas/line/all/clear-night.svg',
    NA:'./icons/none.svg',
  },
  meteocons: {
    CLOUDLESS: './icons/sun.svg',
    SUNNY: './icons/sun.svg',
    FAIR: './icons/sun.svg',
    PARTLY_CLOUDY: './icons/cloudy.svg',
    MOSTLY_CLOUDY: './icons/cloud11.svg',
    CLOUDY: './icons/cloud11.svg',
    VERY_CLOUDY: './icons/cloudy1.svg',
    OVERCAST: './icons/cloudy1.svg',
    FOGGY: './icons/lines.svg',
    DRIZZLE: './icons/rainy.svg',
    LIGHT_SHOWERS: './icons/rainy.svg',
    SHOWERS: './icons/rainy1.svg',
    RAIN_SNOW: './icons/weather3.svg',
    SNOW_SHOWER: './icons/snowy.svg',
    THUNDERSTORM: './icons/lightning1.svg',
    SNOW: './icons/snowy2.svg',
    SCATTERED_THUNDERSTORM: './icons/sunny-sleet-storm.svg',
    HAZE: './icons/weather.svg',
    CLOUDLESS_NIGHT: './icons/moon.svg',
    FAIR_NIGHT: './icons/moon.svg',
    PARTLY_CLOUDY_NIGHT: './icons/cloud1.svg',
    MOSTLY_CLOUDY_NIGHT: './icons/cloud11.svg',
    CLOUDY_NIGHT: './icons/cloud11.svg',
    VERY_CLOUDY_NIGHT: './icons/cloudy1.svg',
    OVERCAST_NIGHT: './icons/cloudy1.svg',
    LIGHT_SHOWERS_NIGHT: './icons/rainy.svg',
    SHOWERS_NIGHT: './icons/rainy1.svg',
    THUNDERSTORM_NIGHT: './icons/lightning1.svg',
    SCATTERED_THUNDERSTORM_NIGHT: './icons/lightning2.svg',
    SNOW_SHOWER_NIGHT: './icons/snowy.svg',
    SNOW_NIGHT: './icons/snowy2.svg',
    RAIN_SNOW_NIGHT: './icons/weather3.svg',
    HAZE_NIGHT: './icons/weather1.svg',
    FOGGY_NIGHT: './icons/lines.svg',
    DRIZZLE_NIGHT: './icons/rainy.svg',
    NA: './icons/none.svg',
    CLEAR: './icons/weather.svg',
  },
  weathericons: {
    CLEAR: './icons/weather/wi/wi-night-clear.svg',
    CLOUDLESS: './icons/weather/wi/wi-day-sunny.svg',
    SUNNY: './icons/weather/wi/wi-day-sunny.svg',
    FAIR: './icons/weather/wi/wi-day-cloudy.svg',
    PARTLY_CLOUDY: './icons/weather/wi/wi-day-cloudy-high.svg',
    MOSTLY_CLOUDY: './icons/weather/wi/wi-day-cloudy.svg',
    CLOUDY: './icons/weather/wi/wi-cloudy.svg',
    VERY_CLOUDY: './icons/weather/wi/wi-cloudy.svg',
    OVERCAST: './icons/weather/wi/wi-cloudy.svg',
    FOGGY: './icons/weather/wi/wi-fog.svg',
    DRIZZLE: './icons/weather/wi/wi-sprinkle.svg',
    LIGHT_SHOWERS: './icons/weather/wi/wi-rain-mix.svg',
    SHOWERS: './icons/weather/wi/wi-rain.svg',
    RAIN_SNOW: './icons/weather/wi/wi-rain-mix.svg',
    SNOW_SHOWER: './icons/weather/wi/wi-sleet.svg',
    THUNDERSTORM: './icons/weather/wi/wi-storm-showers.svg',
    SNOW: './icons/weather/wi/wi-snow.svg',
    SCATTERED_THUNDERSTORM: './icons/weather/wi/wi-thunderstorms.svg',
    CLEAR_NIGHT: './icons/weather/wi/wi-night-clear.svg',
    PARLY_CLOUDY_NIGHT: './icons/weather/wi/wi-night-alt-cloudy.svg',
    CLOUDY_NIGHT: './icons/weather/wi/wi-night-alt-cloudy.svg',
    MOSTLY_CLOUDY_NIGHT: './icons/weather/wi/wi-cloudy.svg',
    LIGHT_SHOWERS_NIGHT: './icons/weather/wi/wi-night-alt-showers.svg',
    SHOWERS_NIGHT: './icons/weather/wi/wi-night-alt-rain.svg',
    THUNDERSTORM_NIGHT: './icons/weather/wi/wi-night-alt-thunderstorm.svg',
    FOGGY_NIGHT: './icons/weather/wi/wi-night-fog.svg',
    NA: './icons/weather/wi/wi-na.svg',
  },
}
