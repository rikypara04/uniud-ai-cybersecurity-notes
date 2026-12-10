% Exercise 3 - Funny Planning
% Compile-time parameters: cars, battery slots, horizon, permanent_stop.
#const k=4.
#const b=8.
#const horizon=40.
#const permanent_stop=1.

car(1..k).
time(0..horizon).
tick(0..horizon-1).

pos(C,0,0) :- car(C).
charge(C,0,b) :- car(C).

% At each tick every car moves, stops/waits, donates, or plugs in.
1 { move(C,T); stop(C,T); donate(C,T); plugin(C,T) } 1 :- car(C), tick(T).

% Boundary cars cannot perform impossible transfer roles.
:- plugin(1,T), tick(T).
:- donate(k,T), tick(T).

% Donation and plugin are the two synchronized sides of one transfer.
:- donate(C,T), not plugin(C+1,T).
:- plugin(C,T), C > 1, not donate(C-1,T).

% Move needs one charged battery.
:- move(C,T), charge(C,T,0).

% Transfer preconditions: donor full, recipient not full, same location.
:- donate(C,T), charge(C,T,Q), Q != b.
:- plugin(C,T), charge(C,T,Q), Q >= b.
:- donate(C,T), pos(C,T,P1), pos(C+1,T,P2), P1 != P2.

% State transition: movement (position units are 10 km).
pos(C,T+1,P+1) :- move(C,T), pos(C,T,P).
pos(C,T+1,P) :- not move(C,T), pos(C,T,P), tick(T).

% Battery transition. A transfer removes one full battery from donor and
% installs it into the recipient; move consumes one battery.
charge(C,T+1,Q-1) :- move(C,T), charge(C,T,Q).
charge(C,T+1,Q-1) :- donate(C,T), charge(C,T,Q).
charge(C,T+1,Q+1) :- plugin(C,T), charge(C,T,Q).
charge(C,T+1,Q) :- stop(C,T), charge(C,T,Q).

% Optional permanent-stop constraint (set permanent_stop=0 to disable).
stopped(C,T+1) :- stop(C,T), permanent_stop=1.
stopped(C,T+1) :- stopped(C,T), tick(T), permanent_stop=1.
:- stopped(C,T), not stop(C,T), tick(T), permanent_stop=1.

max_units(M) :- M = 0..horizon, M = #max { P : pos(C,horizon,P), car(C) }.
max_km(KM) :- max_units(M), KM = 10*M.
#maximize { M@1 : max_units(M) }.

#show move/2.
#show stop/2.
#show donate/2.
#show plugin/2.
#show max_km/1.
