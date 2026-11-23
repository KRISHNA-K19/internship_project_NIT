-- Script: scripts/create_test_users.sql
-- Description: Standalone idempotent script to provision or reset Supabase Auth users and their role profiles
-- Author: Engineering Team

-- Create or update Auth users with valid encrypted passwords (Password123!)
INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at
) VALUES
('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Factory Admin"}', false, NOW(), NOW()),
('a0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'salesman_a@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Salesman A (Tamil Nadu)"}', false, NOW(), NOW()),
('a0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'salesman_b@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Salesman B (Karnataka)"}', false, NOW(), NOW()),
('a0000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'supervisor@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Production Supervisor"}', false, NOW(), NOW()),
('a0000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'accountant@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Auditor & Accountant"}', false, NOW(), NOW()),
('a0000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@vibevault.local', crypt('Password123!', gen_salt('bf')), NOW(), '{"provider":"email","providers":["email"]}', '{"full_name":"Managing Director (Owner)"}', false, NOW(), NOW())
ON CONFLICT (id) DO UPDATE SET 
    encrypted_password = crypt('Password123!', gen_salt('bf')),
    email_confirmed_at = NOW(),
    updated_at = NOW();

-- Create or update public user profiles with corresponding application roles
INSERT INTO public.user_profiles (id, email, full_name, role, phone) VALUES
('a0000000-0000-0000-0000-000000000001', 'admin@vibevault.local', 'Factory Admin', 'admin', '+919876543210'),
('a0000000-0000-0000-0000-000000000002', 'salesman_a@vibevault.local', 'Salesman A (Tamil Nadu)', 'salesman', '+919876543211'),
('a0000000-0000-0000-0000-000000000003', 'salesman_b@vibevault.local', 'Salesman B (Karnataka)', 'salesman', '+919876543212'),
('a0000000-0000-0000-0000-000000000004', 'supervisor@vibevault.local', 'Production Supervisor', 'production', '+919876543213'),
('a0000000-0000-0000-0000-000000000005', 'accountant@vibevault.local', 'Auditor & Accountant', 'accountant', '+919876543214'),
('a0000000-0000-0000-0000-000000000006', 'owner@vibevault.local', 'Managing Director (Owner)', 'owner', '+919876543215')
ON CONFLICT (id) DO UPDATE SET 
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    phone = EXCLUDED.phone,
    is_active = TRUE;
