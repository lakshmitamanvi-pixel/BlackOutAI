import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Loads mqtt.js from CDN (https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js) if not already present on window.
 */
function getMqttLibrary() {
  if (typeof window !== 'undefined' && window.mqtt) {
    return Promise.resolve(window.mqtt);
  }
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      return reject(new Error('Window object not available'));
    }
    if (window.mqtt) {
      return resolve(window.mqtt);
    }
    const existing = document.querySelector('script[src*="mqtt"]');
    if (existing) {
      const handleLoad = () => {
        cleanup();
        if (window.mqtt) resolve(window.mqtt);
        else reject(new Error('window.mqtt undefined after script load'));
      };
      const handleError = (e) => {
        cleanup();
        reject(new Error('Failed to load mqtt.js from CDN: ' + (e?.message || 'network error')));
      };
      const cleanup = () => {
        existing.removeEventListener('load', handleLoad);
        existing.removeEventListener('error', handleError);
      };
      existing.addEventListener('load', handleLoad);
      existing.addEventListener('error', handleError);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js';
    script.async = true;
    script.onload = () => {
      if (window.mqtt) resolve(window.mqtt);
      else reject(new Error('window.mqtt undefined after dynamic load'));
    };
    script.onerror = () => reject(new Error('Failed to load mqtt.js from CDN'));
    document.head.appendChild(script);
  });
}

/**
 * Hook for live ESP32 MQTT connection:
 * - Broker: wss://broker.hivemq.com:8884/mqtt
 * - Topic: pcc/blackoutai/data
 * - Command: pcc/blackoutai/cmd ("D:<n>")
 * - Broker status ONLY from real events:
 *     "connect" -> "Broker connected"
 *     "close"/"error" -> "Broker disconnected"
 * - ESP status:
 *     "ESP live" if message arrived in last 3s
 *     else "ESP offline / waiting for data"
 * - Check every 1s with setInterval using lastMsg timestamp
 * - Before first message: all fields "--", mains status "Waiting for data"
 * - Stale flag: true if ESP offline after having received data
 */
export function useMqtt() {
  const [brokerStatus, setBrokerStatus] = useState('Broker disconnected');
  const [espStatus, setEspStatus] = useState('ESP offline / waiting for data');
  const [isStale, setIsStale] = useState(false);
  const [lastPacket, setLastPacket] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);

  const clientRef = useRef(null);
  const lastMsgTimestampRef = useRef(null);

  // Requirement 3: Check ESP liveness every 1s using lastMsg timestamp
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const lastMsg = lastMsgTimestampRef.current;
      if (lastMsg && now - lastMsg <= 3000) {
        setEspStatus('ESP live');
        setIsStale(false);
      } else {
        setEspStatus('ESP offline / waiting for data');
        if (lastMsg !== null) {
          setIsStale(true);
        }
      }
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  // Requirement 2: Connect to HiveMQ MQTT broker on button click
  const connect = useCallback(async () => {
    if (clientRef.current && clientRef.current.connected) return;

    try {
      setErrorMessage(null);
      const mqttLib = await getMqttLibrary();
      const connectFn = mqttLib.connect || mqttLib;

      // Unique client ID without Math.random()
      const clientId = 'blackoutai_' + Date.now().toString(36);
      const brokerUrl = 'wss://broker.hivemq.com:8884/mqtt';

      const options = {
        clientId,
        clean: true,
        connectTimeout: 10000,
        reconnectPeriod: 2000,
        path: '/mqtt',
      };

      const client = connectFn(brokerUrl, options);
      clientRef.current = client;

      // Requirement 2: Show broker status ONLY from real events
      client.on('connect', () => {
        console.log('[MQTT] Connected to', brokerUrl);
        setBrokerStatus('Broker connected');
        setErrorMessage(null);

        // Subscribe to data topic
        client.subscribe('pcc/blackoutai/data', { qos: 0 }, (err) => {
          if (err) {
            console.error('[MQTT] Subscribe failed:', err);
            setErrorMessage('Subscription to data topic failed');
          } else {
            console.log('[MQTT] Subscribed to pcc/blackoutai/data');
          }
        });
      });

      client.on('close', () => {
        console.log('[MQTT] Connection closed');
        setBrokerStatus('Broker disconnected');
      });

      client.on('error', (err) => {
        console.error('[MQTT] Client error:', err);
        setBrokerStatus('Broker disconnected');
        setErrorMessage(err?.message || 'MQTT connection error');
      });

      // Requirement 5: JSON.parse in try/catch (log errors instead of silently failing)
      client.on('message', (topic, payload) => {
        try {
          if (topic === 'pcc/blackoutai/data') {
            const raw = payload ? payload.toString() : '';
            const lines = raw.split('\n');

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) continue;

              try {
                const data = JSON.parse(trimmed);
                if (data && typeof data === 'object') {
                  lastMsgTimestampRef.current = Date.now();
                  setLastPacket(data);
                  setEspStatus('ESP live');
                  setIsStale(false);
                  setErrorMessage(null);
                }
              } catch (err) {
                console.error('[MQTT] JSON parse error in on_message:', err, 'raw:', trimmed);
              }
            }
          }
        } catch (err) {
          console.error('[MQTT] Unhandled error in on_message callback:', err);
        }
      });

    } catch (err) {
      setBrokerStatus('Broker disconnected');
      setErrorMessage(err?.message || 'Failed to initialize MQTT client');
    }
  }, []);

  // Disconnect handler
  const disconnect = useCallback(() => {
    if (clientRef.current) {
      try {
        clientRef.current.end(true);
      } catch (err) {
        // ignore
      }
      clientRef.current = null;
    }
    setBrokerStatus('Broker disconnected');
    setEspStatus('ESP offline / waiting for data');
    setErrorMessage(null);
  }, []);

  // Command publisher: "D:<n>" to pcc/blackoutai/cmd
  const sendDark = useCallback((n) => {
    if (!clientRef.current || !clientRef.current.connected) {
      return false;
    }
    const payload = `D:${n}`;
    clientRef.current.publish('pcc/blackoutai/cmd', payload, { qos: 0 });
    return true;
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (clientRef.current) {
        try {
          clientRef.current.end(true);
        } catch (err) {
          // ignore
        }
        clientRef.current = null;
      }
    };
  }, []);

  const isConnected = brokerStatus === 'Broker connected';

  return {
    isConnected,
    brokerStatus,
    espStatus,
    isStale,
    errorMessage,
    lastPacket,
    connect,
    disconnect,
    sendDark,
  };
}
