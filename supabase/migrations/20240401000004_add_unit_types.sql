-- Migration: 20240401000004_add_unit_types.sql
-- Description: Add GRAM and CARTON to unit_type enum to support all brief units
-- Author: Engineering Team

ALTER TYPE unit_type ADD VALUE IF NOT EXISTS 'GRAM';
ALTER TYPE unit_type ADD VALUE IF NOT EXISTS 'CARTON';
