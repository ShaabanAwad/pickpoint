import * as L from '../js/logic.js';
import { DEFAULT_STOPS, DEFAULT_SETTINGS } from '../js/config.js';
import assert from 'node:assert/strict';
const now = Date.now();
const order = L.tripStops(DEFAULT_STOPS,'m');
const s = {...DEFAULT_SETTINGS};
let {trip, id} = L.makeBooking(null, order, {tripId:'2026-11-28_m', uid:'a', name:'A', seats:[6,7], from:'s100', to:'obour'}, s, now);
assert.equal(L.passengerSeatState(trip,order,6,0,3,'b',now),'taken');
// segment after obour free for seat 6
assert.equal(L.seatFree(trip,order,6,3,4,now),true);
let r2 = L.makeBooking(trip, order, {tripId:'x',uid:'b',name:'B',seats:[6],from:'obour',to:'photonx'}, s, now);
assert.throws(()=>L.makeBooking(r2.trip, order, {uid:'c',name:'C',seats:[6],from:'helio',to:'awsati'}, s, now), /اتحجز/);
assert.throws(()=>L.makeBooking(r2.trip, order, {uid:'c',name:'C',seats:[1,2,3,4],from:'helio',to:'awsati'}, s, now), /أقصى/);
// driver view before start: seat 6 online (A)
let d = L.driverSeatState(r2.trip, order, 6, now); assert.equal(d.state,'online'); assert.equal(d.current.name,'A'); assert.equal(d.bookings.length,2);
// after passing obour: A done, current B
r2.trip.lastStop='obour'; d = L.driverSeatState(r2.trip, order, 6, now); assert.equal(d.current.name,'B'); assert.equal(d.bookings.length,1);
// pending expiry
const sp={...s, requireApproval:true, timeoutMin:1};
let r3 = L.makeBooking(null, order, {tripId:'2026-11-28_m',uid:'p',name:'P',seats:[1],from:'awsati',to:'photonx'}, sp, now);
assert.equal(L.driverSeatState(r3.trip,order,1,now).state,'pending');
assert.equal(L.driverSeatState(r3.trip,order,1,now+61000).state,'free');
r3.trip.lastStop='awsati'; assert.equal(L.driverSeatState(r3.trip,order,1,now).state,'free');
// evening order reversed
const eo=L.tripStops(DEFAULT_STOPS,'e'); assert.equal(eo[0].id,'photonx');
// upcoming trips
const t = L.upcomingTrips(new Date(2026,10,27,22,0), s); console.log(t.map(x=>L.tripLabel(x,new Date(2026,10,27,22,0))));
// insertion: adly mansour approx 30.146,31.421 between obour and photonx -> index 4
console.log('ins', L.insertIndex(DEFAULT_STOPS,{lat:30.146,lng:31.421}));
console.log('dist obour->photonx', L.fmtDist(L.distanceToStop(order[0],order,0,4)));
console.log('ok');
