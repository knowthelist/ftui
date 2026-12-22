/*
* Weather text component for FTUI version 3
*
* Copyright (c) 2026 Mario Stephan
* Under MIT License (http://www.opensource.org/licenses/mit-license.php)
*
* https://github.com/knowthelist/ftui
*/

import { FtuiLabel } from '../label/label.component.js';
import * as ftuiHelper from '../../modules/ftui/ftui.helper.js';
import {
  dwdCloudDescriptions,
  dwdWeatherDescriptions,
} from './weather.map.js';

const mappings = {
  'dwd-weather': dwdWeatherDescriptions,
  'dwd-cloud': dwdCloudDescriptions,
};

class FtuiWeatherText extends FtuiLabel {

  constructor(properties) {
    super(Object.assign(FtuiWeatherText.properties, properties));
  }

  static get properties() {
    return {
      condition: '',
      mapping: 'dwd-weather',
    };
  }

  static get observedAttributes() {
    return [...this.convertToAttributes(FtuiWeatherText.properties), ...super.observedAttributes];
  }

  onAttributeChanged(name, value) {
    switch (name) {
      case 'condition':
      case 'mapping':
        this.updateWeatherText();
        break;
      default:
        super.onAttributeChanged(name, value);
        break;
    }
  }

  onConnected() {
    this.updateWeatherText();
    super.onConnected();
  }

  updateWeatherText() {
    if (!this.mainSlotElement) {
      return;
    }

    const mapping = mappings[this.mapping];
    if (!mapping) {
      ftuiHelper.error('[ftui-weather-text] Unknown mapping: ' + this.mapping);
      this.text = 'Wetter unbekannt';
      return;
    }

    if (this.mapping === 'dwd-cloud') {
      if (!ftuiHelper.isNumeric(this.condition)) {
        this.text = '';
        return;
      }

      const step = ftuiHelper.getStepKey(mapping, this.condition);
      this.text = step === undefined ? '' : mapping[step];
      return;
    }

    if (!ftuiHelper.isNumeric(this.condition)) {
      this.text = '';
      return;
    }

    this.text = ftuiHelper.getMatchingValue(mapping, this.condition);
  }

}

window.customElements.define('ftui-weather-text', FtuiWeatherText);
