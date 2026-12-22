/*
* Weather icon component for FTUI version 3
*
* Copyright (c) 2019-2020 Mario Stephan <mstephan@shared-files.de>
* Under MIT License (http://www.opensource.org/licenses/mit-license.php)
*
* https://github.com/knowthelist/ftui
*/

import { FtuiIcon } from '../icon/icon.component.js';
import { providerSet, iconSet } from './weather.map.js';

export class FtuiWeatherIcon extends FtuiIcon {

  constructor(properties) {
    super(Object.assign(FtuiWeatherIcon.properties, properties));
  }

  static get properties() {
    return {
      provider: 'proplanta',
      iconSet: 'meteocons',
      condition: '',
      name: '',
      rgb: '',
    };
  }

  static get observedAttributes() {
    return [...this.convertToAttributes(FtuiWeatherIcon.properties), ...super.observedAttributes];
  }

  onAttributeChanged(name, newValue) {
    switch (name) {
      case 'condition': {
        const provider = providerSet[this.provider];
        const icons = iconSet[this.iconSet] || {};

        const condition = typeof provider === 'function'
          ? provider(newValue)
          : provider && provider[newValue];

        this.loadIcon(icons[condition] || 'icons/none.svg');
        break;
      }
      default:
        super.onAttributeChanged(name, newValue);
        break;
    }
  }

}

window.customElements.define('ftui-weather-icon', FtuiWeatherIcon);
