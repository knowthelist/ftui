
import {
  Subject, parseReadingId, isDefined,
  log, error,
  dateFormat,
  getReadingID,
  isAppVisible,
  triggerEvent,
} from './ftui.helper.js';
import { backendService } from './backend.service.js';

class FhemService {
  constructor() {
    this.config = {
      fhemDir: '',
      csrf: '',
      refresh: {
        filter: ''
      },
      update: {
        filter: ''
      }
    };

    this.csrfRequest = null;
    this.availabilityRequest = null;
    
    this.states = {
      lastRefresh: 0,
      fhemConnectionIsRestarting: false,
      backendAvailable: null,
      backendAutoDisabled: false,
      connection: {
        lastEventTimestamp: new Date(),
        failures: 0,
        filter: '',
        timer: null,
        availabilityTimer: null,
        result: null,
      },
      refresh: {
        lastTimestamp: new Date(),
        timer: null,
        request: null,
        result: null,
      }
    };

    this.readingsMap = new Map();

    // Initialize local event subjects
    this.debugEvents = new Subject();
    this.errorEvents = new Subject();
    
    // Subscribe to backend service events after initialization
    setTimeout(() => {
      if (backendService) {
        this.debugEvents.subscribe(msg => backendService.debugEvents.publish(msg));
        this.errorEvents.subscribe(msg => backendService.errorEvents.publish(msg));
      }
    }, 0);
  }

  setConfig(config) {
    const previousFhemDir = this.config.fhemDir;

    this.config = {
      ...this.config,
      ...config,
      refresh: {
        ...this.config.refresh,
        ...(config.refresh || {}),
      },
      update: {
        ...this.config.update,
        ...(config.update || {}),
      }
    };

    if (config.fhemDir && config.fhemDir !== previousFhemDir) {
      this.config.csrf = '';
      this.csrfRequest = null;
      this.availabilityRequest = null;
      this.states.backendAvailable = null;
      this.states.backendAutoDisabled = false;
    }
  }

  hasActiveSubscriptions() {
    return Array.from(this.readingsMap.values())
      .some(value => value.events.observers.length && value.device !== 'local');
  }

  markBackendUnavailable(reason) {
    this.states.backendAvailable = false;
    this.states.isOffline = true;
    this.disconnect();
    log(1, '[fhemService] backend unavailable, retrying: ' + reason);
    this.scheduleAvailabilityRetry();
  }

  scheduleAvailabilityRetry(delay = 5) {
    if (this.states.backendAutoDisabled || this.states.connection.availabilityTimer) {
      return;
    }
    this.states.connection.availabilityTimer = setTimeout(() => {
      this.states.connection.availabilityTimer = null;
      this.ensureBackendAvailable().then(isAvailable => {
        if (isAvailable) {
          this.states.isOffline = false;
          this.refresh();
          this.connect();
        }
      });
    }, delay * 1000);
  }

  createUnavailableResponse() {
    return {
      status: 204,
      ok: true,
      statusText: 'FHEM backend unavailable',
      text: function () { return Promise.resolve(''); },
      json: function () { return Promise.resolve({ Results: [] }); },
    };
  }

  detectBackendAvailability() {
    if (!this.config.fhemDir) {
      this.states.backendAvailable = false;
      return Promise.resolve(false);
    }

    if (this.states.backendAutoDisabled) {
      return Promise.resolve(false);
    }

    if (this.availabilityRequest) {
      return this.availabilityRequest;
    }

    const url = new URL(this.config.fhemDir);
    url.search = new URLSearchParams({
      XHR: '1',
    });

    const options = {
      cache: 'no-cache',
      username: this.config.username,
      password: this.config.password,
    };

    this.availabilityRequest = fetch(url, options)
      .then(response => {
        if (response.status < 200 || response.status > 299) {
          throw new Error(response.statusText || 'FHEM endpoint returned non-OK status');
        }
        return Promise.all([
          Promise.resolve(response.headers.get('X-FHEM-csrfToken')),
          response.text(),
        ]);
      })
      .then(result => {
        const csrfToken = result[0];
        const responseText = result[1];
        const isHtmlResponse = /<html[\s>]/i.test(responseText);
        const isAvailable = Boolean(csrfToken) || !isHtmlResponse;
        this.states.backendAvailable = isAvailable;
        this.states.backendAutoDisabled = !isAvailable;
        if (isAvailable) {
          this.states.isOffline = false;
        }
        if (!isAvailable) {
          this.disconnect();
          log(1, '[fhemService] backend check failed: endpoint did not look like FHEM');
        }
        this.availabilityRequest = null;
        return isAvailable;
      })
      .catch(err => {
        this.availabilityRequest = null;
        this.states.backendAvailable = false;
        this.scheduleAvailabilityRetry();
        log(1, '[fhemService] backend availability check failed: ' + (err.message || err));
        return false;
      });

    return this.availabilityRequest;
  }

  ensureBackendAvailable() {
    if (this.states.backendAvailable === true && !this.states.backendAutoDisabled) {
      return Promise.resolve(true);
    }
    if (this.states.backendAvailable === false && this.states.backendAutoDisabled) {
      return Promise.resolve(false);
    }
    return this.detectBackendAvailability();
  }

  getReadingEvents(readingName) {
    if (isDefined(readingName)) {
      const readingItem = this.getReadingItem(readingName);
      return readingItem.events;
    } else {
      // empty dummy object
      return { subscribe: () => { }, unsubscribe: () => { } }
    }
  }

  getReadingItem(readingIdOrName) {
    const [readingId, device, reading] = parseReadingId(readingIdOrName);
    if (!this.readingsMap.has(readingId)) {
      this.readingsMap.set(readingId, { data: { id: readingId }, events: new Subject(), device: device, reading: reading });
    }
    if (this.readingsMap.has(readingId)) {
      return this.readingsMap.get(readingId);
    } else {
      return {};
    }
  }

  updateReadingItem(readingID, newData, doPublish = true) {
    log(3, 'FhemService.updateReadingItem - update for ', readingID, 'newData=', newData, 'doPublish=', doPublish);
    const readingItem = this.getReadingItem(readingID);
    if (readingItem.data) {
      readingItem.data = Object.assign(readingItem.data, newData);
      if (doPublish) {
        readingItem.events.publish(readingItem.data);
      }
    }
  }

  createFilterParameter() {
    if (!this.config.refresh || !this.config.update) {
      this.config.refresh = { filter: '' };
      this.config.update = { filter: '' };
    }

    const readingsArray = Array.from(this.readingsMap.values())
      .filter(value => value.events.observers.length && value.device !== 'local');
    const devs = [... new Set(readingsArray.map(value => value.device))];
    const reads = [... new Set(readingsArray.map(value => value.reading || 'STATE'))];
    const devicelist = devs.length ? devs.join() : '';
    const readinglist = reads.length ? reads.join(' ') : '';

    this.config.update.filter = this.config.updateFilter ? this.config.updateFilter : devicelist + ', ' + readinglist;
    this.config.refresh.filter = this.config.refreshFilter ? this.config.refreshFilter : devicelist + ' ' + readinglist;

    log(2, '[fhemService] - created filter with ' + devs.length + ' devices');
    return { devs, reads };
  }

  isFhemWebInternal(deviceName) {
    return deviceName.includes('FHEMWEB') && deviceName.match(/WEB_\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}_\d{5}/);
  }

  forceRefresh() {
    if (this.states.backendAutoDisabled) {
      return;
    }
    const { websocket, filter } = this.states.connection;
    const isCurrent = websocket && filter === this.config.update.filter;
    if (isCurrent && websocket.readyState === WebSocket.OPEN) {
      // keep the connection, only fetch the values
      this.refreshNow();
      return;
    }
    if (!isCurrent) {
      // connect first, onopen fetches the values: changes in between would be lost otherwise
      this.reconnect();
    }
    // fetch the values even if the websocket cannot be established
    const requested = Date.now() / 1000;
    setTimeout(() => {
      if (this.states.lastRefresh < requested) {
        this.refreshNow();
      }
    }, 2000);
  }

  refreshNow() {
    this.states.lastRefresh = 0;
    this.refresh();
  }

  startRefreshInterval(delay) {
    log(1, '[refresh] next start in (ms):' + (delay || this.config.refreshInterval * 1000));
    clearInterval(this.states.refresh.timer);
    this.states.refresh.timer = setTimeout(() => {
      // get current values of readings every x seconds
      this.refresh();
      this.startRefreshInterval();
    }, (delay || this.config.refreshInterval * 1000));
  }

  refresh() {
    if (this.states.backendAutoDisabled) {
      return;
    }

    if (this.states.backendAvailable !== true) {
      this.ensureBackendAvailable().then(isAvailable => {
        if (isAvailable) {
          this.refresh();
        }
      });
      return;
    }

    const now = Date.now() / 1000;
    if (
      !isAppVisible() ||
      (this.config.refresh.filter
        && this.config.refresh.filter.length < 2)
      || (now - this.states.lastRefresh) < this.config.refreshInterval
    ) { return; }
    log(1, '[refresh] start now');
    const startRefresh = Date.now();
    this.states.lastRefresh = now;

    // invalidate all readings for detection of outdated ones
    this.readingsMap.forEach(reading => reading.data.invalid = true);
    const startJsonlist2 = Date.now();
    this.states.refresh.request =
      this.sendCommand('jsonlist2 ' + this.config.refresh.filter)
        .then(res => {
          if (!res.ok) {
            throw new Error(res.statusText || 'FHEM refresh returned a non-OK status');
          }
          return res.json();
        })
        .then(fhemJSON => this.parseRefreshResult(fhemJSON, startRefresh, startJsonlist2))
        .catch(refreshError => {
          this.states.refresh.result = refreshError.message || String(refreshError);
          this.errorEvents.publish('<u>FHEM Command failed</u><br>' + refreshError);
        });
  }

  parseRefreshResult(fhemJSON = {}, startRefresh = Date.now(), startJsonlist2 = startRefresh) {
    const endJsonlist2 = Date.now();
    const startRead = endJsonlist2;

    // outdated, the response of a later request has already been applied
    if (startRefresh < this.states.refresh.appliedStart) {
      return;
    }

    // import the whole fhemJSON
    if (fhemJSON.Results) {
      this.states.refresh.appliedStart = startRefresh;
      fhemJSON.Results.forEach(device => {
        if (!this.isFhemWebInternal(device.Name)) {
          this.parseRefreshResultSection(device.Name, device.Internals, startRefresh);
          this.parseRefreshResultSection(device.Name, device.Attributes, startRefresh);
          this.parseRefreshResultSection(device.Name, device.Readings, startRefresh);
        }
      });

      // finished
      const duration = Date.now() - startRefresh;
      const paramCount = fhemJSON.Results.length;
      this.debugEvents.publish({
        text: 'Full refresh done in ' + duration.toFixed(0) + 'ms for ' + paramCount + ' parameter(s)',
        level: 3,
      });
      log(1, '[refresh] done');
      this.states.refresh.duration = duration * 1000;
      this.states.refresh.lastTimestamp = new Date();
      this.states.refresh.result = 'ok';
      const now = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
      this.updateReadingItem('ftui-lastEvent', {
        invalid: false,
        value: '?',
        time: now,
        update: now,
      });

      this.onUpdateDone();
    } else {
      const err = 'request failed: Result is null';
      error(1, '[refresh] error ' + err);
      this.states.refresh.result = err;
      this.errorEvents.publish('<u>Refresh ' + err + ' </u><br>');

    }
    const endRead = Date.now();
    const performanceText =
      'get jsonlist2: ' + (endJsonlist2 - startJsonlist2).toFixed(0) + ' ms<br>' +
      'read jsonlist2: ' + (endRead - startRead).toFixed(0) + ' ms<br>' +
      'refresh: ' + (endRead - startRefresh).toFixed(0) + ' ms<br>';
    try {
      this.debugEvents.publish({ text: performanceText, level: 3 });
    } catch (debugError) {
      log(1, '[refresh] performance reporting failed:', debugError);
    }
  }

  parseRefreshResultSection(device, section, startRefresh = 0) {
    for (const reading in section) {
      const parameterId = getReadingID(device, reading);
      let parameter = section[reading];
      if (typeof parameter !== 'object') {
        parameter = {
          'Value': parameter,
          'Time': '',
        };
      }

      // is there a subscription, then check and update components
      // (an event received since the request was started is never older than the response)
      if (this.readingsMap.has(parameterId) && !(this.getReadingItem(parameterId).liveAt >= startRefresh)) {
        const parameterData = this.getReadingItem(parameterId).data;
        const doPublish = (parameterData.value !== parameter.Value || parameterData.time !== parameter.Time);
        const now = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');

        log(5, ['handleUpdate()', ' paramerId=', parameterId, ' value=', parameter.Value,
          ' time=', parameter.Time, ' isUpdate=', doPublish].join(''));

        // write into internal cache object
        parameterData.id = parameterId;
        parameterData.invalid = false;
        parameterData.value = parameter.Value;
        parameterData.time = parameter.Time || now;
        parameterData.update = now

        // update components only if necessary
        this.updateReadingItem(parameterId, parameterData, true);
      }
    }
  }

  connect() {
    if (this.states.backendAutoDisabled) {
      return;
    }

    if (this.states.backendAvailable !== true) {
      this.ensureBackendAvailable().then(isAvailable => {
        if (isAvailable) {
          this.connect();
        }
      });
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
      this.states.connection.websocket = null;
    }
    // FHEMWEB expects "since" in seconds
    const since = Math.floor(this.states.connection.lastEventTimestamp.getTime() / 1000);
    this.states.connection.URL = this.config.fhemDir.replace(/^http/i, 'ws') + '?XHR=1&inform=type=status;filter=' +
      this.config.update.filter + ';since=' + since + ';fmt=JSON' +
      '&timestamp=' + Date.now();

    log(1, '[websocket] create new connection - URL = ' + this.states.connection.URL);
    this.states.connection.lastEventTimestamp = new Date();

    const websocket = new WebSocket(this.states.connection.URL);
    this.states.connection.websocket = websocket;
    this.states.connection.filter = this.config.update.filter;
    websocket.onopen = () => {
      if (this.states.connection.websocket === websocket) {
        this.debugEvents.publish({ backend: 'fhem', connectionStatus: 'connected' });
        if (this.states.connection.failures > 1) {
          this.debugEvents.publish({ text: 'Connected to FHEM again', level: 1 });
        }
        this.states.connection.failures = 0;
        this.refreshNow();
      }
    };
    websocket.onclose = (event) => {
      let reason;
      if (event.code == 1006) {
        reason = 'The connection was closed abnormally, e.g., without sending or receiving a Close control frame';
      } else { reason = 'Unknown reason'; }
      log(1, '[websocket] closed! reason=' + reason + ' - URL = ' + event.target.url);
      // if current socket closes then restart websocket
      if (this.states.connection.websocket === websocket) {
        this.states.connection.websocket = null;
        // the token is not valid anymore if FHEM has been restarted
        this.config.csrf = '';
        // first retry after 1 s without a message, then every 5 s
        const failures = ++this.states.connection.failures;
        if (failures === 2 && isAppVisible()) {
          this.errorEvents.publish('Connection to FHEM lost, retrying every 5 seconds');
        }
        log(2, '[websocket] disconnected - retry to connect');
        this.reconnect(failures === 1 ? 1 : 5);
      }
    };
    websocket.onerror = (event) => {
      error(1, '[websocket] error event', event);
    };
    websocket.onmessage = (msg) => {
      this.handleFhemEvent(msg.data);
    };
    log(2, '[websocket] created');
  }

  disconnect() {
    log(2, '[websocket] try to stop connection');
    clearInterval(this.states.connection.timer);
    if (this.states.connection.websocket) {
      if (this.states.connection.websocket.readyState === WebSocket.OPEN ||
        this.states.connection.websocket.readyState === WebSocket.CONNECTING) {
        this.states.connection.websocket.close();
      }
      this.states.connection.websocket = null;
      log(2, '[websocket] stopped');
    } else {
      log(2, '[websocket] no connection found');
    }
  }

  reconnect(delay = 0) {
    if (this.states.backendAutoDisabled) {
      return;
    }
    if (isAppVisible()) {
      log(2, '[websocket] restart connection');
      clearTimeout(this.states.connection.timer);
      this.disconnect();

      this.states.connection.timer = setTimeout(() => {
        this.connect();
      }, delay * 1000);
    } else {
      log(2, '[websocket] app is not visible => do not restart connection');
    }

  }

  handleFhemEvent(data) {
    data.split(/\n/).forEach(line => {
      if (isDefined(line) && line !== '' && line.endsWith(']') && !this.isFhemWebInternal(line)) {
        try {
          const [id, value, html] = JSON.parse(line);
          const isTimestamp = id.match(/-ts$/);
          const parameterId = isTimestamp ? id.replace(/-ts$/, '') : id;
          if (this.readingsMap.has(parameterId)) {
            const parameterData = this.readingsMap.get(parameterId).data;
            const isSTATE = (value !== html);
            const isTrigger = (value === '' && html === '');
            const doPublish = (isTimestamp || isSTATE || isTrigger);

            parameterData.update = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
            parameterData.id = parameterId;
            parameterData.invalid = false;
            if (isTimestamp) {
              parameterData.time = value;
            } else if (isSTATE) {
              parameterData.time = parameterData.update;
              parameterData.value = value;
            } else if (!isTimestamp) {
              parameterData.value = value;
            }
            if (doPublish) {
              this.readingsMap.get(parameterId).liveAt = Date.now();
            }
            this.updateReadingItem(parameterId, parameterData, doPublish);
            this.updateReadingItem('ftui-lastEvent', {
              invalid: false,
              name: parameterData.id,
              value: parameterData.value,
              time: parameterData.time,
              update: parameterData.update,
            });
          }
        } catch (parseError) {
          error(1, '[websocket] invalid FHEM message', parseError);
          this.errorEvents.publish('Invalid message from FHEM');
        }
      }
    });
    this.states.connection.lastEventTimestamp = new Date();
  }

  updateFhem(cmdLine) {
    if (this.states.backendAutoDisabled) {
      return Promise.resolve(this.createUnavailableResponse());
    }

    if (!this.states.isOffline) {
      const promise = this.sendCommand(cmdLine)
      this.debugEvents.publish({ text: cmdLine, level: 2 });
      return promise;
    } else {
      this.errorEvents.publish('<u>App is offline</u><br>sendToFhem failed');
      return Promise.reject(new Error('App is offline'));
    }
  }

  sendCommand(cmdline = '', async = '0') {
    if (this.states.backendAutoDisabled) {
      return Promise.resolve(this.createUnavailableResponse());
    }

    return this.ensureCSrf()
      .then(() => {
        const url = new URL(this.config.fhemDir);
        const params = {
          cmd: cmdline,
          asyncCmd: async,
          fwcsrf: this.config.csrf,
          XHR: '1',
        };
        const options = {
          username: this.config.username,
          password: this.config.password,
        };
        url.search = new URLSearchParams(params);
        log(1, '[fhemService] send to FHEM: ' + cmdline);
        return fetch(url, options);
      })
      .then(response => {
        if (!response.ok) {
          if (response.status === 400) {
            this.config.csrf = '';
            this.markBackendUnavailable('FHEM command returned HTTP 400');
          }
          throw new Error(response.statusText || 'FHEM command returned a non-OK status');
        }
        return response;
      })
      .catch(err => {
        if (this.states.backendAutoDisabled) {
          return this.createUnavailableResponse();
        }
        throw err;
      });
  }

  onUpdateDone() {
    triggerEvent('updateDone');
    this.publishInvalidReadings();
  }

  publishInvalidReadings() {
    this.readingsMap.forEach(reading => {
      if (reading.data.invalid) {
        reading.data.update = dateFormat(new Date(), 'YYYY-MM-DD hh:mm:ss');
        reading.events.publish(reading.data);
      }
    })
  }

  fetchCSrf() {
    if (!this.config.fhemDir) {
      return Promise.reject(new Error('FHEM URL is not configured'));
    }

    if (this.config.csrf) {
      return Promise.resolve(this.config.csrf);
    }

    if (this.csrfRequest) {
      return this.csrfRequest;
    }

    this.csrfRequest = fetch(this.config.fhemDir + '?XHR=1', {
      cache: 'no-cache',
      username: this.config.username,
      password: this.config.password,
    })
      .then(response => {
        if (!response.ok) {
          throw new Error(response.statusText || 'FHEM CSRF request returned a non-OK status');
        }
        this.config.csrf = response.headers.get('X-FHEM-csrfToken');
        log(1, 'Got csrf from FHEM:' + this.config.csrf);
        this.csrfRequest = null;
        return this.config.csrf;
      })
      .catch(fetchError => {
        this.csrfRequest = null;
        this.config.csrf = '';
        this.markBackendUnavailable(fetchError.message || fetchError);
        throw fetchError;
      });

    return this.csrfRequest;
  }

  ensureCSrf() {
    if (this.config.csrf) {
      return Promise.resolve(this.config.csrf);
    }

    return this.fetchCSrf();
  }

  scheduleHealthCheck() {
    if (this.states.backendAutoDisabled) {
      return;
    }
    // request dummy fhem event
    if (this.states.connection.websocket &&
      this.states.connection.websocket.readyState === WebSocket.OPEN) {
      this.states.connection.websocket.send('uptime');
    }
    // check in 3 seconds
    setTimeout(() => {
      this.healthCheck();
    }, 3000);
  }

  healthCheck() {
    const timeDiff = new Date() - this.states.connection.lastEventTimestamp;
    if (isAppVisible() && timeDiff / 1000 > 6) {
      log(1, 'No update event since ' + timeDiff / 1000 + 'secondes -> restart connection');
      // onopen fetches the values
      this.reconnect();
    }
  }

}

// instance singleton here
export const fhemService = new FhemService();
