/*
* Backwards-compatible alias for ftui-weather-icon.
*/

import { FtuiWeatherIcon } from './weather-icon.component.js';

class FtuiWeather extends FtuiWeatherIcon {}

window.customElements.define('ftui-weather', FtuiWeather);
