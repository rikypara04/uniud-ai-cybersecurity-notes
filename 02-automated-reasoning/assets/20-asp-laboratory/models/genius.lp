% Exercise 2 - Genius
% f(W): wish W is fulfilled; ignored(1): wish 1 has no operative effect.

{ f(1..3) }.
{ ignored(1) }.

% Wish 1: do the opposite of wish 2.
% Wish 2 says "do not fulfil wish 3"; its opposite is "fulfil wish 3".
f(1) :- f(3), not ignored(1).
:- f(1), not f(3).
:- f(3), not ignored(1), not f(1).

% Wish 2 is fulfilled exactly when wish 3 is not fulfilled.
f(2) :- not f(3).
:- f(2), f(3).
:- not f(2), not f(3).

% Wish 3 is fulfilled exactly when wish 1 is ignored.
f(3) :- ignored(1).
ignored(1) :- f(3).

% An ignored wish cannot simultaneously count as fulfilled.
:- ignored(1), f(1).

#show f/1.
#show ignored/1.
