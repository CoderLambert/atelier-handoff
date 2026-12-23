// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract Vault {
    uint256 public totalLocked;

    function deposit(uint256 amount) external {
        totalLocked += amount;
    }
}
