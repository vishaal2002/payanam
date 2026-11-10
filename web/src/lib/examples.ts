import type { TripRequest } from './trip';

/** Starting points for first-time visitors: Indian roads, one per way of travelling. */
export const EXAMPLES: { title: string; trip: TripRequest }[] = [
  {
    title: 'Over the Bhor ghat',
    trip: {
      mode: 'motorcycle',
      loadLbs: 0,
      from: { id: 'ex-bom', name: 'Mumbai', detail: 'Maharashtra, India', lat: 19.076, lng: 72.8777 },
      to: { id: 'ex-pnq', name: 'Pune', detail: 'Maharashtra, India', lat: 18.5204, lng: 73.8567 },
    },
  },
  {
    title: 'Delhi smog, then NH48',
    trip: {
      mode: 'car',
      loadLbs: 0,
      from: { id: 'ex-del', name: 'New Delhi', detail: 'Delhi, India', lat: 28.6139, lng: 77.209 },
      to: { id: 'ex-jai', name: 'Jaipur', detail: 'Rajasthan, India', lat: 26.9124, lng: 75.7873 },
    },
  },
  {
    title: 'Freight down the Golden Quadrilateral',
    trip: {
      mode: 'truck',
      loadLbs: 35_000,
      from: { id: 'ex-blr', name: 'Bengaluru', detail: 'Karnataka, India', lat: 12.9716, lng: 77.5946 },
      to: { id: 'ex-maa', name: 'Chennai', detail: 'Tamil Nadu, India', lat: 13.0827, lng: 80.2707 },
    },
  },
  {
    title: 'Ride to the palace city',
    trip: {
      mode: 'bike',
      loadLbs: 0,
      from: { id: 'ex-srp', name: 'Srirangapatna', detail: 'Karnataka, India', lat: 12.4146, lng: 76.7041 },
      to: { id: 'ex-mys', name: 'Mysuru', detail: 'Karnataka, India', lat: 12.2958, lng: 76.6394 },
    },
  },
];
