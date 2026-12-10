% Exercise 1 - numbins
#const k=3.
#const d=4.

bin(1..k).
item(I) :- p(I,_).     % I is an item if exists a fact p(I, something).
                       % conclusion :- conditions.

% Assign every occurrence exactly once.
1 { in(I,B) : bin(B) } 1 :- item(I).

% (a) no bin is empty
:- bin(B), not 1 { in(I,B) : item(I) }.        % :- forbidden_conditions.

% (b) equal values cannot be in the same bin
:- in(I,B), in(J,B), I < J, p(I,V), p(J,V).

% Calculates the sum S of the values V of the elements in bin B.
sum(B,S) :- bin(B), S = #sum { V,I : in(I,B), p(I,V) }.
% V,I creates a unique tuple for each occurrence:
% V is the value being summed.
% I is the element’s unique index.
% For example, p(1,2) and p(3,2) become (2,1) and (2,3), so Clingo treats them as two separate occurrences of value 2.
% Without I, identical values might be treated as the same aggregate element instead of being counted separately.
% #sum adds the first element V, while I uniquely identifies each occurrence by definition.

% (c) nondecreasing sums
:- sum(B,S1), sum(B+1,S2), B < k, S1 > S2.

% (d) every pair of sums differs by at most d
:- sum(B1,S1), sum(B2,S2), B1 < B2, S2-S1 > d.

#show in/2.
#show sum/2.
