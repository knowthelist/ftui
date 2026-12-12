/**

  Home Assistant Service for FTUI
*
* Copyright (c) 2025 Mario Stephan <mstephan@shared-files.de>
* Under MIT License (http://www.opensource.org/licenses/mit-license.php)
*
* https://github.com/knowthelist/ftui
*
* Add this to your configuration.yaml to allow connections from FTUI:

  http:
    cors_allowed_origins:
      - http://fhem.home.arpa:8083
      - http://fhem:8083
    use_x_forwarded_for: true
    trusted_proxies:
      - 172.168.101.0/24
*/

import {
  Subject, debounce, isDefined,
  log, error,
  dateFormat,
  isAppVisible,
} from './ftui.helper.js';
import { backendService } from './backend.service.js';
import { config, initializeConfig } from '../../config.js';

class HomeAssistantService {
  constructor() {

    this.states = {
      lastRefresh: 0,
      haConnectionIsRestarting: false,
      isOffline: false,
      refresh: {
        lastTimestamp: new Date(),
        timer: null,
        request: null,
        result: null,
      },
      connection: {
        lastEventTimestamp: new Date(),
        timer: null,
        healthTimer: null,
        pongTimer: null,
        result: null,
      },
    };
    
    this.statesMap = new Map();
    this.messageId = 1;
    this.subscriptionCallbacks = new Map();
    this.init();
  }

  async init() {

    this.config = {
      homeAssistantEnabled: false,
      haUrl: '',
      token: '',
      refresh: {
        filter: ''
      },
      update: {
        filter: ''
      },
    };

    await initializeConfig();

    this.pendingSubscriptions = new Set();
    this.missingConfigWarningShown = false;
    this.applyHomeAssistantConfig(config.homeAssistant);

    // Helper methods for events
    this.debugEvents = {
      publish: (msg) => backendService.debugEvents.publish(msg)
    };
    this.errorEvents = {
      publish: (msg) => backendService.errorEvents.publish(msg)
    };

    // define debounced function
    this.debouncedUpdateHA = debounce(this.updateHA, this);

    this._serviceHandlers = {
      light: this._handleLightCommand.bind(this),
      switch: this._handleToggleCommand.bind(this),
      automation: this._handleToggleCommand.bind(this),
      button: this._handleButtonCommand.bind(this),
      input_button: this._handleButtonCommand.bind(this),
      media_player: this._handleMediaPlayerCommand.bind(this),
      number: this._handleNumberCommand.bind(this)
    };
  }
  
  setConfig(config) {
    const homeAssistantConfig = config.homeAssistant || {};

    this.config = {
      ...this.config,
      ...config,
      homeAssistantEnabled: typeof homeAssistantConfig.enabled === 'boolean'
        ? homeAssistantConfig.enabled
        : this.config.homeAssistantEnabled,
      haUrl: typeof homeAssistantConfig.url === 'string'
        ? homeAssistantConfig.url.trim()
        : this.config.haUrl,
      token: typeof homeAssistantConfig.token === 'string'
        ? homeAssistantConfig.token.trim()
        : this.config.token,
      refresh: {
        ...this.config.refresh,
        ...(config.refresh || {}),
      },
      update: {
        ...this.config.update,
        ...(config.update || {}),
      }
    };
  }

  applyHomeAssistantConfig(homeAssistantConfig = {}) {
    if (typeof homeAssistantConfig.enabled === 'boolean') {
      this.config.homeAssistantEnabled = homeAssistantConfig.enabled;
    }
    if (typeof homeAssistantConfig.url === 'string') {
      this.config.haUrl = homeAssistantConfig.url.trim();
    }
    if (typeof homeAssistantConfig.token === 'string') {
      this.config.token = homeAssistantConfig.token.trim();
    }
  }

  isHomeAssistantEnabled() {
    return this.config.homeAssistantEnabled === true;
  }

  isHomeAssistantConfigured() {
    return Boolean(
      this.isHomeAssistantEnabled()
      && this.config.haUrl
      && this.config.token
      && this.config.token !== 'HA_TOKEN'
    );
  }

  hasHomeAssistantCredentials() {
    return Boolean(
      this.config.haUrl
      && this.config.token
      && this.config.token !== 'HA_TOKEN'
    );
  }

  hasActiveSubscriptions() {
    return Boolean(
      (this.pendingSubscriptions && this.pendingSubscriptions.size > 0)
      || Array.from(this.statesMap.values()).some(value => value.events.observers.length > 0)
    );
  }

  shouldUseWebsocket() {
    return this.hasActiveSubscriptions() && this.isHomeAssistantConfigured();
  }

  warnIfMisconfigured() {
    if (this.missingConfigWarningShown || !this.hasActiveSubscriptions() || this.isHomeAssistantConfigured()) {
      return;
    }

    this.missingConfigWarningShown = true;
    this.errorEvents.publish(
      this.isHomeAssistantEnabled() || this.hasHomeAssistantCredentials()
        ? 'Home Assistant bindings are active but Home Assistant is not fully configured'
        : 'Home Assistant bindings are active but Home Assistant support is disabled'
    );
  }

  createFilterParameter() {
    // Get all entities that have active observers (subscriptions)
    const entitiesArray = Array.from(this.statesMap.values())
      .filter(value => value.events.observers.length > 0);
    // Get unique domains and entities
    const domains = [... new Set(entitiesArray.map(value => value.domain))];
    const entities = [... new Set(entitiesArray.map(value => value.domain + '.' + value.entity))];
    // Store filters in config
    this.config.update.filter = entities.join(',');

    // force Refresh on next call
    this.states.lastRefresh = 0;
    log(2, '[haService] - created filter with ' + entities.length + ' entities for domains: ' + domains.join(','));
    return entities;
  }

  getStateEvents(entityId) {
    if (isDefined(entityId)) {
      const stateItem = this.getStateItem(entityId);
      return stateItem.events;
    } else {
      return { subscribe: () => { }, unsubscribe: () => { } }
    }
  }

  getReadingEvents(entityId) {
    // Subscribe to entity state changes
    this.subscribeToEvents(entityId);
    // Return the subject that will receive state updates
    return this.getStateEvents(entityId);
  }

  getStateItem(entityId) {
    if (!this.statesMap.has(entityId)) {
      this.statesMap.set(entityId, {
        data: { id: entityId },
        events: new Subject(),
        domain: entityId.split('.')[0],
        entity: entityId.split('.')[1]
      });
    }
    return this.statesMap.get(entityId);
  }

  updateStateItem(entityId, newData, doPublish = true) {
    log(3, 'HAService.updateStateItem - update for ', entityId, 'newData=', newData, 'doPublish=', doPublish);
    const stateItem = this.getStateItem(entityId);
    if (stateItem.data) {
      stateItem.data = Object.assign(stateItem.data, newData);
      if (doPublish) {
        stateItem.events.publish(stateItem.data);
      }
    }
  }

  subscribeToEvents(entityIds) {
    const entitiesToSubscribe = Array.isArray(entityIds) ? entityIds : [entityIds];

    // Add to pending subscriptions
    entitiesToSubscribe.forEach(entityId => {
      this.pendingSubscriptions.add(entityId);
      // Initialize the state map entry
      this.getStateItem(entityId);
    });

    if (!this.isHomeAssistantConfigured()) {
      this.warnIfMisconfigured();
      return;
    }

    // If we're not connected or authenticating, initiate connection
    if (!this.states.connection.websocket ||
      this.states.connection.websocket.readyState !== WebSocket.OPEN) {
      log(1, '[websocket] No active connection, attempting to connect...');
      this.connect();
      return;
    }

    // If we're connected and authenticated, subscribe immediately
    this.processPendingSubscriptions();
  }

  processPendingSubscriptions() {
    if (this.pendingSubscriptions.size === 0 || !this.shouldUseWebsocket()) {
      return;
    }

    const subscriptionMessage = {
      id: this.messageId++,
      type: 'subscribe_entities',
      entity_ids: Array.from(this.pendingSubscriptions)
    };

    log(2, '[websocket] Subscribing to entities:', Array.from(this.pendingSubscriptions));
    this.states.connection.websocket.send(JSON.stringify(subscriptionMessage));

    // Store callback for this subscription
    this.subscriptionCallbacks.set(subscriptionMessage.id, {
      entityIds: Array.from(this.pendingSubscriptions),
      callback: (event) => this.handleStateChange(event)
    });

    // Clear pending subscriptions
    this.pendingSubscriptions.clear();
  }

  handleStateChange(event) {
    if (event.type === 'event' && event.event.event_type === 'state_changed') {
      const { entity_id, new_state, old_state } = event.event.data;

      if (this.statesMap.has(entity_id)) {
        const now = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
        // Format state data to match FHEM event structure that components expect
        const stateData = {
          id: 'ha-' + entity_id,  // Add ha. prefix back to match subscription
          device: entity_id.split('.')[0],
          reading: entity_id.split('.')[1],
          value: new_state.state,
          time: new_state.last_updated,
          update: now,
          state: new_state.state,
          old_state: old_state ? old_state.state : undefined,
          invalid: false,
          ...new_state.attributes || {} // Flatten attributes directly into stateData
        };

        log(3, '[websocket] State change for:', entity_id, 'New value:', new_state.state);
        this.updateStateItem(entity_id, stateData);

        // Update last event
        this.updateStateItem('ha-lastEvent', {
          invalid: false,
          name: entity_id,
          value: new_state.state,
          time: new_state.last_updated,
          update: now
        });
      }
    }
  }

  connect() {
    if (!this.shouldUseWebsocket()) {
      this.warnIfMisconfigured();
      return;
    }

    if (this.states.connection.websocket &&
      (this.states.connection.websocket.readyState === WebSocket.OPEN ||
        this.states.connection.websocket.readyState === WebSocket.CONNECTING)) {
      log(3, '[websocket] a valid instance has been found - do not newly connect');
      return;
    }

    if (this.states.connection.websocket) {
      this.states.connection.websocket.close();
    }
    this.states.connection.websocket = null;

    const auth = {
      type: 'auth',
      access_token: this.config.token
    };

    const url = this.config.haUrl.replace(/^http/i, 'ws') + '/api/websocket';
    log(2, '[websocket] connecting to Home Assistant at ' + url);
    const websocket = new WebSocket(url);
    this.states.connection.websocket = websocket;
    websocket.onopen = () => {
      if (this.states.connection.websocket !== websocket) {
        return;
      }
      log(2, '[websocket] connected - send auth');
      websocket.send(JSON.stringify(auth));
    };

    websocket.onclose = (event) => {
      log(1, '[websocket] closed! - URL = ' + event.target.url);
      if (this.states.connection.websocket === websocket) {
        this.states.connection.websocket = null;
        this.stopConnectionHealthCheck();
      }
      if (event.target.url === url && this.shouldUseWebsocket()) {
        backendService.debugEvents.publish({
          text: 'Disconnected from Home Assistant<br>Retry in 5s',
          level: 1,
        });
        this.reconnect(5);
      }
    };

    websocket.onerror = (event) => {
      error(1, '[websocket] error event', event);
      backendService.errorEvents.publish('Error with Home Assistant connection');
    };

    websocket.onmessage = (message) => {
      try {
        const data = JSON.parse(message.data);
        log(2, '[websocket] message received', data);
        this.handleHAEvent(data);
      } catch (parseError) {
        error(1, '[websocket] invalid Home Assistant message', parseError);
        this.errorEvents.publish('Invalid message from Home Assistant');
      }
    };
  }

  createStateData(entityId, value, timestamp, attributes = {}) {
    const now = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
    return {
      id: 'ha-' + entityId,
      device: entityId.split('.')[0],
      reading: entityId.split('.')[1],
      value: value,
      time: timestamp || now,
      update: now,
      state: value,
      invalid: false,
      ...attributes
    };
  }

  updateLastEvent(entityId, value, timestamp, context = null) {
    const now = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
    this.updateStateItem('ha-lastEvent', {
      invalid: false,
      name: entityId,
      value: value,
      time: timestamp || now,
      update: now,
      ...(context ? { context } : {})
    });
  }

  handleAuthResult(data) {
    if (data.type === 'auth_ok') {
      log(2, '[websocket] Authentication successful');
      this.debugEvents.publish({ backend: 'ha', connectionStatus: 'connected' });
      this.startConnectionHealthCheck();
      this.resubscribeEntities();
      this.processPendingSubscriptions();
      return true;
    }
    if (data.type === 'auth_invalid') {
      error(1, '[websocket] Authentication failed');
      this.errorEvents.publish('Authentication failed with Home Assistant');
      return true;
    }
    return false;
  }

  handleGetStates(data) {
    if (!(data.type === 'result' && Array.isArray(data.result))) {
      return false;
    }

    const now = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
    this.states.lastRefresh = now;

    data.result
      .filter(state => this.statesMap.has(state.entity_id))
      .forEach(state => {
        const stateData = this.createStateData(
          state.entity_id,
          state.state,
          state.last_updated,
          state.attributes || {}
        );

        log(3, '[websocket] Refresh state for:', state.entity_id, 'Value:', state.state);
        this.updateStateItem(state.entity_id, stateData);
      });

    log(2, '[refresh] Completed refresh of ' + data.result.length + ' entities');
    this.debugEvents.publish({ text: 'Refresh completed', level: 3 });
    return true;
  }

  handleInitialStates(data) {
    if (!(data.type === 'event' && data.event && data.event.a)) {
      return false;
    }

    Object.entries(data.event.a).forEach(([entityId, state]) => {
      if (this.statesMap.has(entityId)) {
        const timestamp = state.lc ?
          dateFormat(new Date(state.lc * 1000), 'YYYY-MM-DD hh:mm:ss') :
          null;

        const stateData = this.createStateData(
          entityId,
          state.s,
          timestamp,
          state.a || {}
        );

        log(3, '[websocket] Initial state for:', entityId, 'Value:', state.s);
        this.updateStateItem(entityId, stateData);
        this.updateLastEvent(entityId, state.s, timestamp);
      }
    });

    this.states.lastRefresh = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
    return true;
  }

  handleStateChanges(data) {
    if (!(data.event && data.event.c)) {
      return false;
    }
    Object.entries(data.event.c).forEach(([entityId, change]) => {
      if (entityId.includes('.') && this.statesMap.has(entityId)) {
        const eventData = change['+'];
        const updateTimestamp = eventData.lu ?
          dateFormat(new Date(eventData.lu * 1000), 'YYYY-MM-DD hh:mm:ss') :
          null;
        const creationTimestamp = eventData.lc ?
          dateFormat(new Date(eventData.lc * 1000), 'YYYY-MM-DD hh:mm:ss') :
          null;

        // eventData.s may be absent when the event is attribute-only.
        // In that case preserve the current stored state value.
        const stateItem = this.getStateItem(entityId);
        const currentState = stateItem.data ? stateItem.data.state : undefined;
        const newState = eventData.s !== undefined ? eventData.s : currentState;

        const stateData = this.createStateData(
          entityId,
          newState,
          updateTimestamp || creationTimestamp,
          eventData.a || {}
        );

        log(3, '[websocket] State change for:', entityId, 'New value:', newState,
          eventData.s === undefined ? '(attribute-only update)' : '');
        this.updateStateItem(entityId, stateData);
        if (eventData.s !== undefined) {
            this.updateLastEvent(entityId, newState, updateTimestamp || creationTimestamp, eventData.c);
        }
      }
    });
    return true;
  }

  handleHAEvent(data) {
    log(2, '[websocket] handleHAEvent', data);
    // Chain of responsibility pattern
    return this.handleAuthResult(data) ||
      this.handleGetStates(data) ||
      this.handleInitialStates(data) ||
      this.handleStateChanges(data) ||
      this.handlePing(data);
  }

  handlePing(data) {
    if (data.type === 'pong') {
      log(3, '[websocket] Received pong response');
      if (this.states.connection.pongTimer &&
        data.id === this.states.connection.pingId) {
        clearTimeout(this.states.connection.pongTimer);
        this.states.connection.pongTimer = null;
        this.states.connection.pingId = null;
      }
      return true;
    }
    return false;
  }
  // Helper method to resubscribe to entities after reconnection
  resubscribeEntities() {
    const entityIds = new Set();
    this.statesMap.forEach((value, key) => {
      if (value.events.observers.length > 0) {
        entityIds.add(key);
      }
    });

    if (entityIds.size > 0) {
      log(2, '[websocket] Resubscribing to entities:', Array.from(entityIds));
      this.subscribeToEvents(Array.from(entityIds));
    }
  }

  /**
   * Send a command to Home Assistant services API
   * @param {string} domain - The domain (e.g., 'light', 'switch', 'input_boolean')
   * @param {string} service - The service to call (e.g., 'turn_on', 'turn_off', 'toggle')
   * @param {Object} data - Service data including entity_id and any additional parameters
   * @returns {Promise} Response from HA API
   */
  async sendCommand(domain, service, data = {}) {
    if (this.states.isOffline) {
      this.errorEvents.publish('<u>App is offline</u><br>Command to HA failed');
      return;
    }

    try {
      const response = await fetch(`${this.config.haUrl}/api/services/${domain}/${service}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data)
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const result = await response.json();
      this.debugEvents.publish({
        text: `Called ${domain}.${service} with ${JSON.stringify(data)}`,
        level: 2,
      });
      return result;
    } catch (error) {
      this.errorEvents.publish('<u>HA Command failed</u><br>' + error);
      throw error;
    }
  }

  async getHistory(entityId, startDate, endDate) {
    if (!this.hasHomeAssistantCredentials()) {
      throw new Error('Home Assistant is not configured');
    }

    const url = `${this.config.haUrl}/api/history/period/${encodeURIComponent(startDate)}?end_time=${encodeURIComponent(endDate)}&filter_entity_id=${encodeURIComponent(entityId)}&minimal_response`;
    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${this.config.token}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Home Assistant history request failed: ${response.status}`);
    }

    return response.json();
  }

  _hexToRgb(hex) {
    hex = hex.replace(/^#/, '');
    const bigint = parseInt(hex, 16);
    return [
      (bigint >> 16) & 255,
      (bigint >> 8) & 255,
      bigint & 255
    ];
  }

  _handleLightCommand(entity, args) {
    let action = 'turn_on';
    let params = { entity_id: entity };
    const command = args[0] ? args[0].toLowerCase() : '';

    switch (command) {
      case 'off':
        action = 'turn_off';
        break;
      case 'on':
        action = 'turn_on';
        break;
      case 'toggle':
        action = 'toggle';
        break;
      case 'brightness':
        action = 'turn_on';
        params.brightness = parseInt(args[1]);
        break;
      default:
        if (args[0] && args[0].startsWith('#')) {
          action = 'turn_on';
          params.rgb_color = this._hexToRgb(args[0]);
        }
    }

    return { service: 'light', action, params };
  }

  _handleToggleCommand(entity, args) {
    let action = 'turn_on';
    const command = args[0] ? args[0].toLowerCase() : '';

    switch (command) {
      case 'off':
        action = 'turn_off';
        break;
      case 'on':
        action = 'turn_on';
        break;
      case 'toggle':
        action = 'toggle';
        break;
      default:
        action = 'turn_on';
    }

    return { action, params: { entity_id: entity } };
  }

  _handleButtonCommand(entity) {
    return { action: 'press', params: { entity_id: entity } };
  }

  _handleMediaPlayerCommand(entity, args) {
    const command = args[0];
    let action = 'turn_on';
    let params = { entity_id: entity };

    if (!command) {
      return { service: 'media_player', action, params };
    }

    const lowerCommand = command.toLowerCase();
    
    // Check for standard media control commands
    switch (lowerCommand) {
      case 'off':
      case 'turn_off':
        action = 'turn_off';
        break;
      case 'on':
      case 'turn_on':
        action = 'turn_on';
        break;
      case 'play':
        action = 'media_play';
        break;
      case 'pause':
        action = 'media_pause';
        break;
      case 'stop':
        action = 'media_stop';
        break;
      case 'next':
      case 'next_track':
        action = 'media_next_track';
        break;
      case 'previous':
      case 'prev':
      case 'previous_track':
        action = 'media_previous_track';
        break;
      case 'volume_set':
      case 'volume':
        action = 'volume_set';
        args.slice(1).forEach(function(arg) {
          var parts = arg.split('=');
          var key = parts[0];
          var val = parts.slice(1).join('=');
          params[key] = isNaN(val) ? val : Number(val);
        });
        break;
      case 'group':
      case 'sync':
      case 'sync_group':
        action = 'group';
        break;
      case 'join':
        action = 'join';
        break;
      case 'unjoin':
        action = 'unjoin';
        break;
      case 'volume_mute':      
      case 'mute':
        action = 'volume_mute';
        params.is_volume_muted = args[1];
        break;
      default:
        // Assume it's a source selection
        action = 'select_source';
        params.source = command;
        break;
    }

    if (action === 'group' || action === 'join' || action === 'unjoin') {
      args.slice(1).forEach(arg => {
        const [key, ...valueParts] = arg.split('=');
        const value = valueParts.join('=');

        if (!key || !value) {
          return;
        }

        if (key === 'group_members' || key === 'members') {
          params.group_members = value.split(',').map(item => item.trim()).filter(Boolean);
        } else {
          params[key] = value === 'true' ? true :
            value === 'false' ? false :
            !isNaN(value) ? Number(value) :
            value;
        }
      });
    }

    return { service: 'media_player', action, params };
  }

  _normalizeEntityList(list) {
    const entries = Array.isArray(list)
      ? list.map(item => String(item || '').trim()).filter(Boolean)
      : String(list || '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);

    return entries.filter(function(item, index) {
      return entries.indexOf(item) === index;
    });
  }

  async _syncMediaPlayerGroup(entity, params = {}) {
    const stateItem = this.getStateItem(entity);
    const attributes = stateItem && stateItem.data ? stateItem.data : {};
    const currentMembers = this._normalizeEntityList(attributes.group_members);
    const requestedMembers = this._normalizeEntityList(params.group_members);
    const currentFollowers = currentMembers.filter(member => member !== entity);
    const hasCoordinator = requestedMembers.indexOf(entity) > -1;
    const requestedFollowers = hasCoordinator
      ? requestedMembers.filter(member => member !== entity)
      : [];
    const membersToAdd = requestedFollowers.filter(member => currentFollowers.indexOf(member) === -1);
    const membersToRemove = currentFollowers.filter(member => requestedFollowers.indexOf(member) === -1);
    const results = [];
    if (membersToRemove.length) {
      results.push(await this.sendCommand('media_player', 'unjoin', {
        entity_id: membersToRemove.length === 1 ? membersToRemove[0] : membersToRemove,
      }));
    }

    if (hasCoordinator && membersToAdd.length) {
      results.push(await this.sendCommand('media_player', 'join', {
        entity_id: entity,
        group_members: membersToAdd,
      }));
    }

    if (!membersToRemove.length && !membersToAdd.length) {
      this.debugEvents.publish({
        text: `No media_player group changes required for ${entity}`,
        level: 3,
      });
    }

    if (!hasCoordinator && requestedMembers.length) {
      this.debugEvents.publish({
        text: `Ignored media_player group additions for ${entity} because the coordinator is not part of the requested group`,
        level: 3,
      });
    }

    return results;
  }

  _handleNumberCommand(entity, args) {
    return {
      service: 'number',
      action: 'set_value',
      params: {
        entity_id: entity,
        value: parseFloat(args[0])
      }
    };
  }

  /**
   * Helper method to parse command strings and call appropriate HA services
   * Example commands:
   * - "light.turn_on entity_id=light.living_room brightness=255"
   * - "switch.toggle entity_id=switch.kitchen"
   * @param {string} command - Command string in format "domain.service key1=value1 key2=value2"
   */
  async parseAndSendCommand(command) {
     let entity;
     let args;
     let domain;
     let handler;
     let action;
     let params;

    try {
       [entity, ...args] = command.trim().split(/\s+/);
       domain = entity.split('.')[0];  // e.g., 'light' from 'light.kitchen'
       handler = this._serviceHandlers[domain];
      if (handler) {
         ({ action, params } = handler(entity, args));
       } else {
         // Default parameter parsing for domains without specific handlers
         // Format: domain.entity action param1=value1 param2=value2
         action = args[0];
         params = { entity_id: entity };

         args.slice(1).forEach(param => {
           const [key, value] = param.split('=');
           params[key] = value === 'true' ? true :
             value === 'false' ? false :
             !isNaN(value) ? Number(value) :
             value;
         });
       }
    } catch (error) {
      this.errorEvents.publish('<u>Invalid command format</u><br>' + error);
      throw error;
    }

     if (domain === 'media_player' && (action === 'group' || ((action === 'join' || action === 'unjoin') && params.group_members))) {
       return await this._syncMediaPlayerGroup(entity, params);
     }

     return await this.sendCommand(domain, action, params);
  }

  /**
   * Update an entity state directly
   * Note: Prefer using sendCommand for most operations as it uses the services API
   */
  async updateHA(entityId, state, attributes = {}) {
    if (this.states.isOffline) {
      this.errorEvents.publish('<u>App is offline</u><br>Update to HA failed');
      return;
    }

    try {
      const response = await fetch(`${this.config.haUrl}/api/states/${entityId}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.config.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          state,
          attributes
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      this.debugEvents.publish({ text: `Updated ${entityId} to ${state}`, level: 2 });
    } catch (error) {
      this.errorEvents.publish('<u>HA Command failed</u><br>' + error);
      throw error;
    }
  }

  reconnect(delay = 5) {
    if (!this.shouldUseWebsocket()) {
      return;
    }

    if (this.states.haConnectionIsRestarting) {
      log(2, '[websocket] reconnection already in progress');
      return;
    }

    this.states.haConnectionIsRestarting = true;
    log(2, '[websocket] try reconnect in ' + delay + 's');

    // Clear existing connection
    if (this.states.connection.websocket) {
      this.states.connection.websocket.close();
      this.states.connection.websocket = null;
    }

    // Clear any existing timer
    if (this.states.connection.timer) {
      clearTimeout(this.states.connection.timer);
    }

    // Set reconnection timer
    this.states.connection.timer = setTimeout(() => {
      this.states.haConnectionIsRestarting = false;
      this.connect();
    }, delay * 1000);
  }

  async refresh() {
    if (this.states.isOffline) {
      this.errorEvents.publish('<u>App is offline</u><br>Refresh failed');
      return;
    }

    if (!this.hasActiveSubscriptions()) {
      return;
    }

    if (!this.isHomeAssistantConfigured()) {
      this.warnIfMisconfigured();
      return;
    }

    const now = Date.now() / 1000;
    if (!isAppVisible() ||
      (this.config.update.filter && this.config.update.filter.length < 2) ||
      (now - this.states.lastRefresh) < this.config.refreshInterval) {
      return;
    }

    try {
      // Get filtered entities list
      const entities = this.createFilterParameter();
      if (entities.length === 0) {
        return;
      }

      // Check WebSocket connection
      if (!this.states.connection.websocket ||
        this.states.connection.websocket.readyState !== WebSocket.OPEN) {
        log(1, '[refresh] No active connection, attempting to connect...');
        this.connect();
        return;
      }

      // Create get_states message (will filter results after receiving)
      const message = {
        id: this.messageId++,
        type: 'subscribe_entities',
        entity_ids: entities
      };

      // Send the request through WebSocket
      log(2, '[refresh] Requesting states for entities:', entities);
      this.states.connection.websocket.send(JSON.stringify(message));

      const timestamp = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
      this.states.lastRefresh = now;

      log(2, '[HA Service] Refresh completed, updated ' + this.statesMap.size + ' entities');
      this.debugEvents.publish({ text: 'Refresh completed', level: 3 });
    } catch (error) {
      this.errorEvents.publish('<u>Refresh failed</u><br>' + error);
      log(1, '[HA Service] Refresh error:', error);
    }
  }

  startRefreshInterval(delay = 0) {
    // Clear any existing timer
    this.stopRefreshInterval();
    this.states.refresh.timer = setTimeout(() => {
      // get current values of readings every x seconds
      this.refresh();
      this.startRefreshInterval();
    }, (delay || this.config.refreshInterval * 1000));
    log(2, '[HA Service] Started refresh interval: ' + this.config.refreshInterval + 's');
  }

  stopRefreshInterval() {
    if (this.states.refresh.timer) {
      clearInterval(this.states.refresh.timer);
      this.states.refresh.timer = null;
      log(2, '[HA Service] Stopped refresh interval');
    }
  }

  forceRefresh() {
    return this.refresh();
  }

  disconnect() {
    this.stopConnectionHealthCheck();
    if (this.states.connection.timer) {
      clearTimeout(this.states.connection.timer);
      this.states.connection.timer = null;
    }

    if (this.states.connection.websocket) {
      this.states.connection.websocket.close();
      this.states.connection.websocket = null;
    }
  }

  startConnectionHealthCheck() {
    this.stopConnectionHealthCheck();
    this.states.connection.healthTimer = setInterval(() => {
      this.checkConnectionHealth();
    }, 30000);
    this.checkConnectionHealth();
  }

  stopConnectionHealthCheck() {
    if (this.states.connection.healthTimer) {
      clearInterval(this.states.connection.healthTimer);
      this.states.connection.healthTimer = null;
    }
    if (this.states.connection.pongTimer) {
      clearTimeout(this.states.connection.pongTimer);
      this.states.connection.pongTimer = null;
    }
    this.states.connection.pingId = null;
  }

  checkConnectionHealth() {
    const websocket = this.states.connection.websocket;
    if (!websocket || websocket.readyState !== WebSocket.OPEN) {
      return;
    }

    try {
      const pingId = this.messageId++;
      this.states.connection.pingId = pingId;
      websocket.send(JSON.stringify({ id: pingId, type: 'ping' }));
      this.states.connection.pongTimer = setTimeout(() => {
        if (this.states.connection.websocket !== websocket ||
          this.states.connection.pingId !== pingId) {
          return;
        }
        error(1, '[ha] Health check timed out');
        this.reconnect(5);
      }, 10000);
    } catch (err) {
      error(1, '[ha] Health check failed:', err);
      this.reconnect(5);
    }
  }

  scheduleHealthCheck() {
    if (!this.hasActiveSubscriptions()) {
      return;
    }

    if (!this.isHomeAssistantConfigured()) {
      this.warnIfMisconfigured();
      return;
    }

    // Check websocket connection health
    if (!this.states.connection.websocket ||
      this.states.connection.websocket.readyState !== WebSocket.OPEN) {
      log(1, '[ha] Health check: No active connection, attempting to reconnect...');
      this.connect();
    } else {
      // Send ping message to check connection
      const pingMessage = {
        id: this.messageId++,
        type: 'ping'
      };
      try {
        this.states.connection.websocket.send(JSON.stringify(pingMessage));
      } catch (err) {
        error(1, '[ha] Health check failed:', err);
        this.reconnect(5);
      }
    }
  }
}

// instance singleton here
export const haService = new HomeAssistantService();