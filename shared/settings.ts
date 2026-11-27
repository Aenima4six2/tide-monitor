export type Settings = {
  alertMode?: 'baseline' | 'custom';
  threshold: number | null;
  margin: number;
  anomaly: number;
  notifications: {
    threshold: boolean;
    abnormal: boolean;
    anomaly: boolean;
    advisory: boolean;
    astronomical: boolean;
    forecast: boolean;
  };
};
export const defaultSettings: Settings = {
  alertMode: 'baseline',
  threshold: null,
  margin: 0.2,
  anomaly: 0.75,
  notifications: {
    threshold: true,
    abnormal: true,
    anomaly: true,
    advisory: true,
    astronomical: true,
    forecast: true,
  },
};
